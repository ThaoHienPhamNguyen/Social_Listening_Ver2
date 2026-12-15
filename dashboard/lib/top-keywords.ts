import type { CandidateTopic } from './types';

// Distinct keywords ranked across every input row (caller pre-filters to
// category + shortlisted + window — see get-sector-metrics.ts's callers for
// the exact scoping). Used for the "Từ khóa nổi bật" pill list — ver2 has no
// separate tag/description field, so the most prominent shortlisted keywords
// stand in for it.
//
// metric_value means different things per source (YouTube = views, RSS =
// article count, Google Trends = searches), so raw sums let YouTube's
// 100k–1M views drown every news keyword (seen 2026-12-14). Each keyword's
// total within a source is divided by that source's top total, putting every
// source on a 0–1 scale, and those shares are summed across sources.
export function extractTopKeywords(candidates: CandidateTopic[], limit = 12): string[] {
  const bySource = new Map<string, Map<string, number>>();
  for (const c of candidates) {
    const totals = bySource.get(c.source) ?? new Map<string, number>();
    totals.set(c.keyword, (totals.get(c.keyword) ?? 0) + c.metric_value);
    bySource.set(c.source, totals);
  }

  const scores = new Map<string, number>();
  for (const totals of bySource.values()) {
    const top = Math.max(...totals.values());
    for (const [keyword, total] of totals) {
      const share = top > 0 ? total / top : 0;
      scores.set(keyword, (scores.get(keyword) ?? 0) + share);
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([keyword]) => keyword);
}
