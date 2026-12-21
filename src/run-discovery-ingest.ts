import { createClient } from '@supabase/supabase-js';
import { getRequiredEnv } from './lib/env';
import { SupabaseCandidateTopicRepository } from './lib/candidate-topic-repository';
import { SupabaseArticleRepository } from './lib/article-repository';
import { SupabaseTopicArticleDataRepository } from './lib/topic-article-data-repository';
import { GoogleTrendsSource } from './lib/google-trends-source';
import { YouTubeTrendingSource } from './lib/youtube-source';
import { RssTopicSource } from './lib/rss-topic-source';
import { RealYouTubeSearchClient } from './lib/youtube-search-client';
import { OpenAiCandidateClassifier } from './lib/candidate-classifier';
import { OpenAiTopicExtractor, type TopicExtractor } from './lib/topic-extractor';
import type { DiscoverySource } from './lib/discovery-source';
import type { CandidateClassifier } from './lib/candidate-classifier';
import { ingestAllDiscoverySources } from './discovery-ingest';
import { KeywordPipeline, isLocalPipelineEnabled } from './lib/keyword-quality/pipeline';
import { isFormatOnlyKeyword } from './lib/youtube-title';
import { recentKeywordsFrom } from './lib/keyword-quality/recent-keywords';
import { TransformersEmbedder } from './lib/keyword-quality/embedder';
import { StoryTopicSource } from './lib/stories/story-topic-source';
import { isStoriesEnabled } from './lib/stories/switch';

async function main() {
  const client = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_KEY'));
  const repo = new SupabaseCandidateTopicRepository(client);
  const articleRepo = new SupabaseArticleRepository(client);
  const articleLinkRepo = new SupabaseTopicArticleDataRepository(client);

  const openaiApiKey = process.env.OPENAI_API_KEY;
  let classifier: CandidateClassifier | undefined;
  let rssTopicExtractor: TopicExtractor | undefined;
  if (openaiApiKey) {
    classifier = new OpenAiCandidateClassifier(openaiApiKey);
    rssTopicExtractor = new OpenAiTopicExtractor(openaiApiKey);
  } else {
    console.error('OPENAI_API_KEY not set — skipping LLM classification and RSS topic extraction');
  }

  // Local keyword pipeline (behind KEYWORD_PIPELINE=local). It owns AI extraction,
  // so the old per-source extractor is not passed when it is enabled. Only RSS
  // gets AI (it already used it); YouTube has its own AI-free instance so the
  // pipeline adds no new paid API calls.
  let keywordPipeline: KeywordPipeline | undefined;
  let youtubeKeywordPipeline: KeywordPipeline | undefined;
  if (isLocalPipelineEnabled()) {
    const recentKeywords = recentKeywordsFrom(repo);
    keywordPipeline = new KeywordPipeline({
      ai: openaiApiKey ? new OpenAiTopicExtractor(openaiApiKey) : undefined,
      recentKeywords,
    });
    youtubeKeywordPipeline = new KeywordPipeline({ recentKeywords, ignoreKeyword: isFormatOnlyKeyword });
  }

  // RSS_TOPICS=stories (repo variable) replaces RSS keywords with stories:
  // docs/superpowers/specs/2026-12-21-rss-stories-design.md.
  const stories = isStoriesEnabled();
  console.log(`RSS topics: ${stories ? 'stories' : 'keywords'}`);
  const sources: DiscoverySource[] = [
    new GoogleTrendsSource(),
    stories
      ? new StoryTopicSource(articleRepo, new TransformersEmbedder(), repo, articleLinkRepo)
      : new RssTopicSource(
          articleRepo,
          keywordPipeline ? undefined : rssTopicExtractor,
          articleLinkRepo,
          undefined,
          keywordPipeline
        ),
  ];

  const youtubeApiKey = process.env.YOUTUBE_API_KEY;
  if (youtubeApiKey) {
    sources.push(new YouTubeTrendingSource(new RealYouTubeSearchClient(youtubeApiKey), youtubeKeywordPipeline));
  } else {
    console.error('YOUTUBE_API_KEY not set — skipping YouTube source');
  }

  const results = await ingestAllDiscoverySources(sources, { repo, classifier });

  let hasErrors = false;
  for (const r of results) {
    console.log(`[${r.source}] fetched=${r.fetched} upserted=${r.upserted} errors=${r.errors.length}`);
    if (r.errors.length > 0) {
      hasErrors = true;
      r.errors.forEach((e) => console.error(`  - ${e}`));
    }
    // OpenAI is optional (out of credit / no access since 2026-11): its
    // failures show as warnings so a red run means real data loss.
    r.aiWarnings.forEach((w) => console.log(`::warning::[${r.source}] ${w}`));
  }

  const degradations = [keywordPipeline, youtubeKeywordPipeline].flatMap((p) => p?.degradations ?? []);
  if (degradations.length > 0) {
    console.error(`keyword pipeline tier issues: ${degradations.join('; ')}`);
    hasErrors = true;
  }

  if (hasErrors) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
