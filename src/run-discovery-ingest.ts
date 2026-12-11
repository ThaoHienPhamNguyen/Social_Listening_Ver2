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
import { CANONICAL_LOOKBACK_DAYS } from './lib/keyword-quality/config';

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
  // so the old per-source extractor is not passed when it is enabled.
  let keywordPipeline: KeywordPipeline | undefined;
  if (isLocalPipelineEnabled()) {
    const dayMs = 24 * 60 * 60 * 1000;
    const utcDay = (d: Date) => d.toISOString().slice(0, 10);
    keywordPipeline = new KeywordPipeline({
      ai: openaiApiKey ? new OpenAiTopicExtractor(openaiApiKey) : undefined,
      recentKeywords: (s) => {
        const now = new Date();
        return repo.getRecentKeywords(s, utcDay(new Date(now.getTime() - CANONICAL_LOOKBACK_DAYS * dayMs)), utcDay(now));
      },
    });
  }

  const sources: DiscoverySource[] = [
    new GoogleTrendsSource(),
    new RssTopicSource(
      articleRepo,
      keywordPipeline ? undefined : rssTopicExtractor,
      articleLinkRepo,
      undefined,
      keywordPipeline
    ),
  ];

  const youtubeApiKey = process.env.YOUTUBE_API_KEY;
  if (youtubeApiKey) {
    sources.push(new YouTubeTrendingSource(youtubeApiKey, new RealYouTubeSearchClient(youtubeApiKey), keywordPipeline));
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
  }

  if (keywordPipeline && keywordPipeline.degradations.length > 0) {
    console.error(`keyword pipeline tier issues: ${keywordPipeline.degradations.join('; ')}`);
    hasErrors = true;
  }

  if (hasErrors) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
