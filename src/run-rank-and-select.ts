import { createClient } from '@supabase/supabase-js';
import { getRequiredEnv } from './lib/env';
import { SupabaseCandidateTopicRepository } from './lib/candidate-topic-repository';
import { rankAndSelect } from './rank-and-select';
import { isStoriesEnabled } from './lib/stories/switch';

async function main() {
  const client = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_KEY'));
  const repo = new SupabaseCandidateTopicRepository(client);

  // RSS stories arrive with growth_rate computed from articles (RSS_TOPICS=stories).
  const result = await rankAndSelect({ repo }, { precomputedGrowthSources: isStoriesEnabled() ? ['rss'] : [] });
  console.log(`evaluated=${result.evaluated} shortlisted=${result.shortlisted}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
