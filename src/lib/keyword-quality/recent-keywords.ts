import type { CandidateTopicRepository } from '../candidate-topic-repository.js';
import { CANONICAL_LOOKBACK_DAYS } from './config.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const utcDay = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * Date window for canonical-name history: from CANONICAL_LOOKBACK_DAYS days ago
 * through today (UTC). `beforeDate` is exclusive, so it is tomorrow: names written
 * by today's earlier runs are reused and the 3 runs/day do not fork one topic
 * into several same-day rows.
 */
export function recentKeywordsWindow(now: Date): { sinceDate: string; beforeDate: string } {
  return {
    sinceDate: utcDay(new Date(now.getTime() - CANONICAL_LOOKBACK_DAYS * DAY_MS)),
    beforeDate: utcDay(new Date(now.getTime() + DAY_MS)),
  };
}

/** `KeywordPipelineDeps.recentKeywords` backed by candidate_topics. */
export function recentKeywordsFrom(
  repo: Pick<CandidateTopicRepository, 'getRecentKeywords'>,
  now: () => Date = () => new Date(),
): (source: string) => Promise<string[]> {
  return (source) => {
    const { sinceDate, beforeDate } = recentKeywordsWindow(now());
    return repo.getRecentKeywords(source, sinceDate, beforeDate);
  };
}
