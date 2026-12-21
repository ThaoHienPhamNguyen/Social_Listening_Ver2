// Dry run of RSS stories for past dates: `npm run eval-stories -- 2026-12-18 2026-12-19`.
// Reads articles and stored names only (no writes); writes eval-output/stories-<date>.md.
// Design: docs/superpowers/specs/2026-12-21-rss-stories-design.md.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { getRequiredEnv } from './lib/env';
import { SupabaseArticleRepository } from './lib/article-repository';
import { SupabaseCandidateTopicRepository } from './lib/candidate-topic-repository';
import { TransformersEmbedder } from './lib/keyword-quality/embedder';
import { recentKeywordsWindow } from './lib/keyword-quality/recent-keywords';
import { loadLexicon } from './lib/keyword-quality/lexicon';
import { buildStories } from './lib/stories/build-stories';
import { splitWindows } from './lib/stories/story-topic-source';
import { BASELINE_DAYS } from './lib/stories/config';
import { publisherOf } from './lib/stories/publisher';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_MEMBERS_SHOWN = 4;
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

async function main() {
  const dates = process.argv.slice(2).filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
  if (dates.length === 0) throw new Error('usage: npm run eval-stories -- YYYY-MM-DD [YYYY-MM-DD ...]');

  const client = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_KEY'));
  const articles = new SupabaseArticleRepository(client);
  const history = new SupabaseCandidateTopicRepository(client);
  const embedder = new TransformersEmbedder();
  const lexicon = loadLexicon();
  mkdirSync('eval-output', { recursive: true });

  for (const date of dates) {
    // "Today" = the whole UTC day, as if the run happened at its end.
    const now = new Date(new Date(`${date}T00:00:00.000Z`).getTime() + DAY_MS);
    const t0 = Date.now();
    const all = await articles.getTitlesBetween(new Date(now.getTime() - (BASELINE_DAYS + 1) * DAY_MS), now);
    const { today, prior } = splitWindows(all, now);
    const { sinceDate, beforeDate } = recentKeywordsWindow(new Date(now.getTime() - 1));
    const storedNames = await history.getRecentKeywords('rss', sinceDate, beforeDate);
    const stories = await buildStories({ today, priorWindows: prior, storedNames, embedder, lexicon });
    const secs = ((Date.now() - t0) / 1000).toFixed(0);

    const lines = [
      `# RSS stories ${date}`,
      '',
      `${today.length} articles today, ${prior.flat().length} in the ${BASELINE_DAYS} prior days; ${stories.length} stories; ${secs}s.`,
      'growth = (papers − baseline) / max(baseline, 1); baseline = average papers per prior day.',
      '',
      '| # | growth | papers | baseline | articles | category | story |',
      '|---|---|---|---|---|---|---|',
    ];
    stories.forEach((s, i) => {
      lines.push(
        `| ${i + 1} | ${s.growth.toFixed(2)} | ${s.papers} | ${s.baseline.toFixed(2)} | ${s.members.length} | ${s.categories.join(', ') || '—'} | ${s.topic ? `[${s.topic}] ` : ''}**${cell(s.name)}** |`
      );
      for (const m of s.members.filter((m) => m.title !== s.name).slice(0, MAX_MEMBERS_SHOWN)) {
        lines.push(`| | | | | | | · ${cell(m.title)} _(${publisherOf(m.url)})_ |`);
      }
    });
    const file = `eval-output/stories-${date}.md`;
    writeFileSync(file, lines.join('\n') + '\n');
    console.log(`${date}: ${stories.length} stories from ${today.length} articles → ${file} (${secs}s)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
