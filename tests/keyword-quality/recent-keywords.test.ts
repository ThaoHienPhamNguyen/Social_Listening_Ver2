import { describe, it, expect } from 'vitest';
import { recentKeywordsWindow, recentKeywordsFrom } from '../../src/lib/keyword-quality/recent-keywords';
import { FakeCandidateTopicRepository } from '../fakes/fake-candidate-topic-repository';
import type { CandidateTopic } from '../../src/types';

describe('recentKeywordsWindow', () => {
  it('spans today back CANONICAL_LOOKBACK_DAYS days, today included (beforeDate is exclusive)', () => {
    expect(recentKeywordsWindow(new Date('2026-12-11T14:30:00Z'))).toEqual({
      sinceDate: '2026-12-04',
      beforeDate: '2026-12-12',
    });
  });
  it('uses UTC days across a month boundary', () => {
    expect(recentKeywordsWindow(new Date('2026-12-31T23:59:59Z'))).toEqual({
      sinceDate: '2026-12-24',
      beforeDate: '2027-01-01',
    });
  });
});

describe('recentKeywordsFrom', () => {
  it("returns today's earlier-run names and the last 7 days, not older ones, for the source only", async () => {
    const repo = new FakeCandidateTopicRepository();
    const row = (source: string, keyword: string, date: string, metric_value = 1) =>
      ({ source, keyword, date, metric_value }) as CandidateTopic;
    repo.candidates.push(
      row('rss', 'hôm nay sớm', '2026-12-11', 5),
      row('rss', 'tuần trước', '2026-12-04', 3),
      row('rss', 'quá cũ', '2026-12-03'),
      row('youtube', 'nguồn khác', '2026-12-11'),
    );
    const recent = recentKeywordsFrom(repo, () => new Date('2026-12-11T05:00:00Z'));
    expect(await recent('rss')).toEqual(['hôm nay sớm', 'tuần trước']);
  });
});
