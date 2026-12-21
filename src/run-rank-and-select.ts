import { createClient } from '@supabase/supabase-js';
import { getRequiredEnv } from './lib/env';
import { SupabaseCandidateTopicRepository } from './lib/candidate-topic-repository';
import { SupabaseTopicArticleDataRepository } from './lib/topic-article-data-repository';
import { rankAndSelect } from './rank-and-select';
import { isStoriesEnabled } from './lib/stories/switch';
import { STALE_MARGIN_MS } from './lib/stories/config';

async function main() {
  const client = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_KEY'));
  const repo = new SupabaseCandidateTopicRepository(client);
  const links = new SupabaseTopicArticleDataRepository(client);

  // RSS stories (RSS_TOPICS=stories) arrive with growth_rate computed from
  // articles, and only the latest RSS run's stories may be shortlisted.
  const stories = isStoriesEnabled();
  const result = await rankAndSelect(
    {
      repo,
      freshKeywords: stories ? (source, date) => links.getLatestWriteKeywords(source, date, STALE_MARGIN_MS) : undefined,
    },
    { precomputedGrowthSources: stories ? ['rss'] : [] }
  );
  console.log(`evaluated=${result.evaluated} shortlisted=${result.shortlisted}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
