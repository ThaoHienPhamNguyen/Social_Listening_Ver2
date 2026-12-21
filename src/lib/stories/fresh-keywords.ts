/**
 * Keywords of the latest write: link rows whose fetched_at is within
 * marginMs of the newest one. StoryTopicSource stamps every link it writes
 * with the run's time, and rank-and-select never touches topic_article_data,
 * so this marks exactly what the latest RSS run produced.
 */
export function latestWriteKeywords(
  rows: { keyword: string; fetched_at?: string | null }[],
  marginMs: number
): Set<string> {
  const stamped = rows
    .map((r) => ({ keyword: r.keyword, t: r.fetched_at ? Date.parse(r.fetched_at) : NaN }))
    .filter((r) => !Number.isNaN(r.t));
  if (stamped.length === 0) return new Set();
  const newest = Math.max(...stamped.map((r) => r.t));
  return new Set(stamped.filter((r) => r.t >= newest - marginMs).map((r) => r.keyword));
}
