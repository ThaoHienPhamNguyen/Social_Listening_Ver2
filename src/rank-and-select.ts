import type { CandidateTopicRepository } from './lib/candidate-topic-repository';
import type { CandidateTopic, Category } from './types';

const CATEGORIES: Category[] = ['tai_chinh', 'giai_tri', 'du_lich'];

export interface RankDeps {
  repo: CandidateTopicRepository;
  now?: () => Date;
  /**
   * Keywords written by a precomputed source's latest run today. Rows of
   * that source with any other keyword are left out of the shortlist.
   * Omitted: every row is eligible.
   */
  freshKeywords?: (source: string, date: string) => Promise<Set<string>>;
}

export interface RankOptions {
  topPerSource?: number;
  /** Per-category floor (default 15, or topPerSource when only that is given). */
  topPerCategory?: number;
  baselineDays?: number;
  /** Sources whose rows arrive with growth_rate already computed (RSS stories). */
  precomputedGrowthSources?: string[];
}

export interface RankResult {
  evaluated: number;
  shortlisted: number;
}

const DEFAULT_TOP_PER_SOURCE = 10;
// More rows per sector than per source: with 13 papers a sector has more
// real stories than 10 (Avengers: Doomsday ranked 11th on 2026-12-21).
const DEFAULT_TOP_PER_CATEGORY = 15;
const DEFAULT_BASELINE_DAYS = 7;
const NEW_KEYWORD_GROWTH_RATE = 999;

/**
 * For precomputed sources, only rows written by that source's latest run
 * are eligible: a story that split, merged or faded between today's runs
 * leaves its earlier row behind (nothing is deleted), and so do the keyword
 * rows of an earlier run on cutover day. Freshness comes from the source's
 * article links (deps.freshKeywords), not candidate_topics.updated_at:
 * rank-and-select's own shortlist updates bump updated_at too, which made
 * stale rows look fresh after a run that wrote nothing (review 2026-12-21).
 */
async function dropStale(
  candidates: CandidateTopic[],
  precomputed: Set<string>,
  today: string,
  freshKeywords: RankDeps['freshKeywords']
): Promise<CandidateTopic[]> {
  if (!freshKeywords) return candidates;
  const fresh = new Map<string, Set<string>>();
  for (const source of precomputed) fresh.set(source, await freshKeywords(source, today));
  return candidates.filter((c) => fresh.get(c.source)?.has(c.keyword) ?? true);
}

/** Highest growth first; for precomputed sources ties go to more articles. */
function byRank(precomputed: Set<string>) {
  return (a: CandidateTopic, b: CandidateTopic): number =>
    (b.growth_rate ?? 0) - (a.growth_rate ?? 0) ||
    (precomputed.has(a.source) && precomputed.has(b.source) ? b.metric_value - a.metric_value : 0);
}

export async function rankAndSelect(deps: RankDeps, options: RankOptions = {}): Promise<RankResult> {
  const now = deps.now ?? (() => new Date());
  const topPerSource = options.topPerSource ?? DEFAULT_TOP_PER_SOURCE;
  const topPerCategory = options.topPerCategory ?? options.topPerSource ?? DEFAULT_TOP_PER_CATEGORY;
  const baselineDays = options.baselineDays ?? DEFAULT_BASELINE_DAYS;
  const today = now().toISOString().slice(0, 10);
  const since = new Date(now().getTime() - baselineDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const precomputed = new Set(options.precomputedGrowthSources ?? []);
  const candidates = await dropStale(await deps.repo.getTodayCandidates(today), precomputed, today, deps.freshKeywords);

  // Clear today's stale winners before recomputing — without this, a keyword
  // that won an earlier run's top-N today but misses this run's stays
  // flagged forever (is_shortlisted is otherwise only ever set, never
  // cleared), accumulating well past topPerSource per source across the
  // day's several cron runs.
  await deps.repo.resetShortlisted(today);

  for (const candidate of candidates) {
    // RSS stories compute their growth from articles when they are written
    // (src/lib/stories/); the keyword-history formula below would overwrite it.
    if (precomputed.has(candidate.source)) {
      candidate.growth_rate = candidate.growth_rate ?? 0;
      continue;
    }
    // No source supplies growth_rate itself any more (Google Trends used to,
    // until its RSS-feed replacement on 2026-11-13 — the feed has no growth
    // figure). Every source fetches with growth_rate: null, but
    // discovery-ingest.ts preserves whatever rank-and-select last computed
    // across same-day re-ingests (so is_shortlisted doesn't get reset either),
    // which means a non-null growth_rate here could be a stale figure from an
    // earlier run today, computed against a metric_value that later
    // re-ingests have since moved past. Recomputing every run keeps the
    // baseline-derived growth_rate as fresh as metric_value always is.
    const recent = await deps.repo.getRecentMetrics(candidate.source, candidate.keyword, since, today);

    let growthRate: number;
    if (recent.length === 0) {
      growthRate = NEW_KEYWORD_GROWTH_RATE;
    } else {
      const baseline = recent.reduce((sum, v) => sum + v, 0) / recent.length;
      growthRate = baseline === 0 ? NEW_KEYWORD_GROWTH_RATE : (candidate.metric_value - baseline) / baseline;
    }

    await deps.repo.updateGrowthRate(candidate.id!, growthRate);
    candidate.growth_rate = growthRate;
  }

  const bySource = new Map<string, CandidateTopic[]>();
  for (const candidate of candidates) {
    const list = bySource.get(candidate.source) ?? [];
    list.push(candidate);
    bySource.set(candidate.source, list);
  }

  const shortlistedKeywords = new Set<string>();
  for (const list of bySource.values()) {
    const top = [...list].sort(byRank(precomputed)).slice(0, topPerSource);
    for (const item of top) {
      shortlistedKeywords.add(item.keyword);
    }
  }

  // Additive floor: a candidate that misses the source-wide top-N can still
  // qualify by being top-N WITHIN its own category — this is what guarantees
  // a dashboard sector page has candidates even on a day where generic
  // trending (sports, lottery — outside all 3 categories) dominates a
  // source's overall top-N. A candidate with no category_hint never enters
  // any of these groups, so it's unaffected — its only path to
  // is_shortlisted stays the source-wide top-N above.
  for (const category of CATEGORIES) {
    for (const list of bySource.values()) {
      const inCategory = list.filter((c) => c.category_hint.includes(category));
      const top = [...inCategory].sort(byRank(precomputed)).slice(0, topPerCategory);
      for (const item of top) {
        shortlistedKeywords.add(item.keyword);
      }
    }
  }

  const shortlistIds = candidates.filter((c) => shortlistedKeywords.has(c.keyword)).map((c) => c.id!);
  if (shortlistIds.length > 0) {
    await deps.repo.markShortlisted(shortlistIds);
  }

  return { evaluated: candidates.length, shortlisted: shortlistedKeywords.size };
}
