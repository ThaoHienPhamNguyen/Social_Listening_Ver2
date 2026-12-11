import { createClient } from '@supabase/supabase-js';
import { getRequiredEnv } from './lib/env';
import { SupabaseCandidateTopicRepository } from './lib/candidate-topic-repository';
import { SupabaseTopicSocialDataRepository } from './lib/topic-social-data-repository';
import { ApifyThreadsSearchClient } from './lib/apify-threads-client';
import { OpenAiTopicExtractor, type TopicExtractor } from './lib/topic-extractor';
import { runDeepCrawl } from './deep-crawl';
import { KeywordPipeline, isLocalPipelineEnabled } from './lib/keyword-quality/pipeline';
import { CANONICAL_LOOKBACK_DAYS } from './lib/keyword-quality/config';

async function main() {
  const client = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_KEY'));
  const candidateRepo = new SupabaseCandidateTopicRepository(client);
  const socialRepo = new SupabaseTopicSocialDataRepository(client);
  const apifyClient = new ApifyThreadsSearchClient(getRequiredEnv('APIFY_TOKEN'));

  const openaiApiKey = process.env.OPENAI_API_KEY;
  let extractor: TopicExtractor | undefined;
  if (openaiApiKey) {
    extractor = new OpenAiTopicExtractor(openaiApiKey);
  } else {
    console.error('OPENAI_API_KEY not set — skipping LLM topic extraction for Threads posts');
  }

  // Local keyword pipeline (behind KEYWORD_PIPELINE=local); it owns AI extraction.
  let keywordPipeline: KeywordPipeline | undefined;
  if (isLocalPipelineEnabled()) {
    const dayMs = 24 * 60 * 60 * 1000;
    const utcDay = (d: Date) => d.toISOString().slice(0, 10);
    keywordPipeline = new KeywordPipeline({
      ai: process.env.OPENAI_API_KEY ? new OpenAiTopicExtractor(process.env.OPENAI_API_KEY) : undefined,
      recentKeywords: (s) => {
        const now = new Date();
        return candidateRepo.getRecentKeywords(s, utcDay(new Date(now.getTime() - CANONICAL_LOOKBACK_DAYS * dayMs)), utcDay(now));
      },
    });
  }

  const result = await runDeepCrawl({
    candidateRepo,
    socialRepo,
    client: apifyClient,
    extractor: keywordPipeline ? undefined : extractor,
    pipeline: keywordPipeline,
  });

  if (result.skipped) {
    console.log('Deep-crawl already ran today — skipped.');
    return;
  }

  console.log(
    `queriesRun=${result.queriesRun} candidatesUpserted=${result.candidatesUpserted} postsUpserted=${result.postsUpserted} errors=${result.errors.length}`
  );
  if (result.errors.length > 0) {
    result.errors.forEach((e) => console.error(`  - ${e}`));
    process.exitCode = 1;
  }

  if (keywordPipeline && keywordPipeline.degradations.length > 0) {
    console.error(`keyword pipeline tier issues: ${keywordPipeline.degradations.join('; ')}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
