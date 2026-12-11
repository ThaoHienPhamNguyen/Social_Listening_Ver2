import { createClient } from '@supabase/supabase-js';
import { getRequiredEnv } from './lib/env';
import { SupabaseFacebookPageDataRepository } from './lib/facebook-page-data-repository';
import { SupabaseCandidateTopicRepository } from './lib/candidate-topic-repository';
import { ApifyFacebookPageScrapeClient } from './lib/apify-facebook-client';
import { ApifyFacebookGroupsScrapeClient } from './lib/apify-facebook-groups-client';
import { runDeepCrawlFacebook } from './deep-crawl-facebook';
import { OpenAiTopicExtractor } from './lib/topic-extractor';
import { KeywordPipeline, isLocalPipelineEnabled } from './lib/keyword-quality/pipeline';
import { CANONICAL_LOOKBACK_DAYS } from './lib/keyword-quality/config';

async function main() {
  const client = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_KEY'));
  const socialRepo = new SupabaseFacebookPageDataRepository(client);
  const candidateRepo = new SupabaseCandidateTopicRepository(client);
  const apifyToken = getRequiredEnv('APIFY_TOKEN');
  const groupsClient = new ApifyFacebookGroupsScrapeClient(apifyToken);
  const pagesClient = new ApifyFacebookPageScrapeClient(apifyToken);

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

  const result = await runDeepCrawlFacebook({ socialRepo, candidateRepo, groupsClient, pagesClient, pipeline: keywordPipeline });

  if (result.skipped) {
    console.log('Facebook deep-crawl already ran today — skipped.');
    return;
  }

  console.log(
    `seedsAttempted=${result.seedsAttempted} candidatesUpserted=${result.candidatesUpserted} postsUpserted=${result.postsUpserted} errors=${result.errors.length}`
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
