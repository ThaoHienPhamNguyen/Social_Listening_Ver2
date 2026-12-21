import { describe, it, expect } from 'vitest';
import { rankAndSelect } from '../src/rank-and-select';
import { FakeCandidateTopicRepository } from './fakes/fake-candidate-topic-repository';
import type { CandidateTopic } from '../src/types';

function candidate(overrides: Partial<CandidateTopic>): CandidateTopic {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    source: 'google_trends',
    keyword: 'x',
    date: '2026-08-21',
    metric_value: 100,
    growth_rate: null,
    category_hint: [],
    is_shortlisted: false,
    ...overrides,
  };
}

const NOW = () => new Date('2026-08-21T09:00:00Z');

// No source supplies growth_rate any more — rank-and-select computes it for
// every row from the 7-day baseline. To get a candidate whose computed
// growth_rate is exactly `growth`, pair today's row with one baseline row
// (metric_value 100) the day before: (100*(1+growth) - 100) / 100 = growth.
function withGrowth(overrides: Partial<CandidateTopic>, growth: number): CandidateTopic[] {
  const today = candidate({ ...overrides, metric_value: 100 * (1 + growth) });
  const baseline = candidate({
    id: `${today.id}-h`,
    source: today.source,
    keyword: today.keyword,
    metric_value: 100,
    date: '2026-08-20',
  });
  return [today, baseline];
}

describe('rankAndSelect', () => {
  it('computes growth_rate for Google Trends from its own baseline too, overwriting any stored value', async () => {
    // Google Trends' RSS feed carries no growth figure (unlike the old
    // scraper's trafficGrowthRate), so it's no longer exempt.
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      candidate({ id: '1', source: 'google_trends', keyword: 'g', metric_value: 500, growth_rate: 2.5 }),
      candidate({ id: '2', source: 'google_trends', keyword: 'g', metric_value: 100, date: '2026-08-20' })
    );

    await rankAndSelect({ repo, now: NOW });

    expect(repo.candidates[0].growth_rate).toBe(4);
  });

  it('computes growth_rate from the 7-day baseline average when missing', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      candidate({ id: '1', keyword: 'bitcoin', source: 'youtube', metric_value: 300, date: '2026-08-21' }),
      candidate({ id: '2', keyword: 'bitcoin', source: 'youtube', metric_value: 100, date: '2026-08-19' }),
      candidate({ id: '3', keyword: 'bitcoin', source: 'youtube', metric_value: 100, date: '2026-08-20' })
    );

    await rankAndSelect({ repo, now: NOW });

    expect(repo.candidates[0].growth_rate).toBe(2);
  });

  it('recomputes growth_rate every run, even if an earlier run that same day already set one', async () => {
    // discovery-ingest.ts preserves growth_rate across same-day re-ingests (it's
    // omitted from the upsert payload once set), and metric_value keeps updating
    // on every re-ingest. If rank-and-select only recomputed growth_rate when it
    // was still null, a later run's fresher metric_value would never be reflected
    // — the shortlist would rank on a stale figure from earlier in the day.
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      // Stale growth_rate=0.5 from an earlier run today; metric_value has since
      // risen to 400 via a later discovery-ingest run.
      candidate({ id: '1', keyword: 'bitcoin', source: 'youtube', metric_value: 400, growth_rate: 0.5, date: '2026-08-21' }),
      candidate({ id: '2', keyword: 'bitcoin', source: 'youtube', metric_value: 100, date: '2026-08-19' }),
      candidate({ id: '3', keyword: 'bitcoin', source: 'youtube', metric_value: 100, date: '2026-08-20' })
    );

    await rankAndSelect({ repo, now: NOW });

    // baseline avg = 100; fresh growth_rate = (400-100)/100 = 3, not the stale 0.5.
    expect(repo.candidates[0].growth_rate).toBe(3);
  });

  it('assigns the sentinel growth_rate to a keyword with no history at all', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(candidate({ id: '1', source: 'youtube', keyword: 'topic mới', metric_value: 50 }));

    await rankAndSelect({ repo, now: NOW });

    expect(repo.candidates[0].growth_rate).toBe(999);
  });

  it('assigns the sentinel growth_rate when the baseline average is zero', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      candidate({ id: '1', source: 'youtube', keyword: 'y', metric_value: 10, date: '2026-08-21' }),
      candidate({ id: '2', source: 'youtube', keyword: 'y', metric_value: 0, date: '2026-08-20' })
    );

    await rankAndSelect({ repo, now: NOW });

    expect(repo.candidates[0].growth_rate).toBe(999);
  });

  it('shortlists only the top N per source by growth_rate, and marks every row (across sources) matching a shortlisted keyword', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      ...withGrowth({ id: '1', source: 'google_trends', keyword: 'a' }, 3),
      ...withGrowth({ id: '2', source: 'google_trends', keyword: 'b' }, 1),
      // The sole youtube candidate: growth_rate starts null (gets computed —
      // sentinel 999, no history) and is trivially youtube's own top-1 either way.
      candidate({ id: '3', source: 'youtube', keyword: 'a' })
    );

    const result = await rankAndSelect({ repo, now: NOW }, { topPerSource: 1 });

    expect(result).toEqual({ evaluated: 3, shortlisted: 1 });
    expect(repo.candidates.find((c) => c.id === '1')!.is_shortlisted).toBe(true);
    expect(repo.candidates.find((c) => c.id === '2')!.is_shortlisted).toBe(false);
    expect(repo.candidates.find((c) => c.id === '3')!.is_shortlisted).toBe(true);
  });

  it('marks a row shortlisted via a keyword that is top-N in a different source, even when it is not top-N in its own source', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      // Source A: keyword 'c' is the only candidate, so it's trivially A's top-N.
      candidate({ id: '1', source: 'google_trends', keyword: 'c' }),
      // Source B: keyword 'c' and 'd' both have baseline history (below), so their
      // growth_rate gets computed (youtube is never skipped) to 1 and 5
      // respectively — 'c' is outranked by 'd' and does NOT make B's own top-N.
      candidate({ id: '2', source: 'youtube', keyword: 'c', metric_value: 100, date: '2026-08-21' }),
      candidate({ id: '3', source: 'youtube', keyword: 'd', metric_value: 300, date: '2026-08-21' }),
      // Baseline history (outside today, picked up by getRecentMetrics only):
      // 'c': (100-50)/50 = 1. 'd': (300-50)/50 = 5.
      candidate({ id: 'h1', source: 'youtube', keyword: 'c', metric_value: 50, date: '2026-08-20' }),
      candidate({ id: 'h2', source: 'youtube', keyword: 'd', metric_value: 50, date: '2026-08-20' })
    );

    const result = await rankAndSelect({ repo, now: NOW }, { topPerSource: 1 });

    expect(result).toEqual({ evaluated: 3, shortlisted: 2 });
    // 'c' is shortlisted because source A confirmed it, so B's 'c' row must also be marked,
    // despite not ranking in B's own top-N slice.
    expect(repo.candidates.find((c) => c.id === '2')!.is_shortlisted).toBe(true);
    expect(repo.candidates.find((c) => c.id === '1')!.is_shortlisted).toBe(true);
    expect(repo.candidates.find((c) => c.id === '3')!.is_shortlisted).toBe(true);
  });

  it('shortlists the top 10 candidates per source by default when topPerSource is not specified', async () => {
    const repo = new FakeCandidateTopicRepository();
    // 10 candidates in one source, ranked 1st (highest growth_rate) through 10th.
    for (let i = 1; i <= 10; i++) {
      repo.candidates.push(
        ...withGrowth({ id: String(i), source: 'google_trends', keyword: `kw${i}` }, 11 - i)
      );
    }
    // An 11th, lowest-ranked candidate that should NOT make the default top-10.
    repo.candidates.push(
      ...withGrowth({ id: '11', source: 'google_trends', keyword: 'kw11' }, 0)
    );

    const result = await rankAndSelect({ repo, now: NOW });

    expect(result.shortlisted).toBe(10);
    for (let i = 1; i <= 10; i++) {
      expect(repo.candidates.find((c) => c.id === String(i))!.is_shortlisted).toBe(true);
    }
    expect(repo.candidates.find((c) => c.id === '11')!.is_shortlisted).toBe(false);
  });

  it('shortlists up to 15 per category by default', async () => {
    const repo = new FakeCandidateTopicRepository();
    for (let i = 1; i <= 16; i++) {
      repo.candidates.push(...withGrowth({ id: String(i), source: 'rss', keyword: `kw${i}`, category_hint: ['giai_tri'] }, 20 - i));
    }

    const result = await rankAndSelect({ repo, now: NOW });

    expect(result.shortlisted).toBe(15);
    expect(repo.candidates.find((c) => c.id === '15')!.is_shortlisted).toBe(true);
    expect(repo.candidates.find((c) => c.id === '16')!.is_shortlisted).toBe(false);
  });

  it('shortlists a candidate that ranks in the top-10 within its own category even though it misses the source-wide top-10', async () => {
    const repo = new FakeCandidateTopicRepository();
    // 12 youtube candidates with no category, ranked 1..12 by growth_rate —
    // the source-wide top-10 keeps only the first 10, so ranks 11 and 12 miss it.
    for (let i = 1; i <= 12; i++) {
      repo.candidates.push(
        candidate({ id: `no-cat-${i}`, source: 'youtube', keyword: `kw${i}`, metric_value: 100 * i })
      );
    }
    // Historical data to establish baselines for growth_rate calculation
    for (let i = 1; i <= 12; i++) {
      repo.candidates.push(
        candidate({ id: `no-cat-h-${i}`, source: 'youtube', keyword: `kw${i}`, metric_value: 10, date: '2026-08-20' })
      );
    }
    // The only tai_chinh-tagged candidate in this source — automatically
    // top-1 within its own category even with a growth_rate lower than all
    // 12 above, so it misses the source-wide top-10 entirely.
    repo.candidates.push(
      candidate({
        id: 'tai-chinh-1',
        source: 'youtube',
        keyword: 'chứng khoán',
        metric_value: 50,
        category_hint: ['tai_chinh'],
      })
    );
    // Historical data for tai_chinh candidate
    repo.candidates.push(
      candidate({
        id: 'tai-chinh-h',
        source: 'youtube',
        keyword: 'chứng khoán',
        metric_value: 100,
        date: '2026-08-20',
      })
    );

    await rankAndSelect({ repo, now: NOW });

    const taiChinh = repo.candidates.find((c) => c.id === 'tai-chinh-1')!;
    expect(taiChinh.is_shortlisted).toBe(true);
  });

  it('resets is_shortlisted to false for a stale winner from an earlier run today that misses the new top-N', async () => {
    // Simulates the 3x/day cron: an earlier run today already marked 'stale'
    // shortlisted, but this run's fresh growth_rate ranking no longer picks it.
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      ...withGrowth({ id: 'stale', source: 'google_trends', keyword: 'stale', is_shortlisted: true }, 1),
      ...withGrowth({ id: 'fresh', source: 'google_trends', keyword: 'fresh', is_shortlisted: false }, 5)
    );

    await rankAndSelect({ repo, now: NOW }, { topPerSource: 1 });

    expect(repo.candidates.find((c) => c.id === 'stale')!.is_shortlisted).toBe(false);
    expect(repo.candidates.find((c) => c.id === 'fresh')!.is_shortlisted).toBe(true);
  });

  it('does not reset is_shortlisted for a different date', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      candidate({ id: 'yesterday', date: '2026-08-20', is_shortlisted: true })
    );

    await rankAndSelect({ repo, now: NOW });

    expect(repo.candidates.find((c) => c.id === 'yesterday')!.is_shortlisted).toBe(true);
  });

  it('does not shortlist a candidate with no category_hint just because same-source candidates elsewhere fill a category top-10', async () => {
    const repo = new FakeCandidateTopicRepository();
    // Today's candidates (date='2026-08-21')
    repo.candidates.push(
      candidate({ id: 'low-1', source: 'youtube', keyword: 'kw-low', metric_value: 50, category_hint: [] })
    );
    for (let i = 1; i <= 10; i++) {
      repo.candidates.push(
        candidate({ id: `du-lich-${i}`, source: 'youtube', keyword: `dl${i}`, metric_value: 100 + i, category_hint: ['du_lich'] })
      );
    }
    // Historical data (date='2026-08-20') to establish baselines for growth_rate calculation
    repo.candidates.push(
      candidate({ id: 'low-h', source: 'youtube', keyword: 'kw-low', metric_value: 100, date: '2026-08-20' })
    );
    for (let i = 1; i <= 10; i++) {
      repo.candidates.push(
        candidate({ id: `du-lich-h-${i}`, source: 'youtube', keyword: `dl${i}`, metric_value: 100, date: '2026-08-20' })
      );
    }

    await rankAndSelect({ repo, now: NOW });

    const low = repo.candidates.find((c) => c.id === 'low-1')!;
    expect(low.is_shortlisted).toBe(false);
  });

describe('rankAndSelect with precomputed growth sources (RSS stories)', () => {
  const T = '2026-08-21T08:00:00.000Z';
  const minutesBefore = (m: number) => new Date(new Date(T).getTime() - m * 60_000).toISOString();

  it('keeps the stored growth_rate for precomputed sources', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      candidate({ id: 'story', source: 'rss', keyword: 'Pomina nộp đơn phá sản', metric_value: 3, growth_rate: 2.5, updated_at: T }),
      // a same-keyword row last week would make the keyword formula overwrite 2.5
      candidate({ id: 'old', source: 'rss', keyword: 'Pomina nộp đơn phá sản', metric_value: 30, date: '2026-08-20', updated_at: T }),
      ...withGrowth({ id: 'gt', keyword: 'giá vàng' }, 1)
    );

    await rankAndSelect({ repo, now: NOW }, { precomputedGrowthSources: ['rss'] });

    expect(repo.candidates.find((c) => c.id === 'story')!.growth_rate).toBe(2.5);
    expect(repo.candidates.find((c) => c.id === 'story')!.is_shortlisted).toBe(true);
    expect(repo.candidates.find((c) => c.id === 'gt')!.growth_rate).toBeCloseTo(1);
  });

  it('only ranks precomputed rows from the latest write', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      candidate({ id: 'fresh', source: 'rss', keyword: 'fresh', growth_rate: 1 }),
      candidate({ id: 'stale', source: 'rss', keyword: 'stale', growth_rate: 9 }),
      candidate({ id: 'gt', source: 'google_trends', keyword: 'giá vàng' })
    );
    const asked: string[] = [];
    const freshKeywords = async (source: string, date: string) => {
      asked.push(`${source}@${date}`);
      return new Set(['fresh']);
    };

    await rankAndSelect({ repo, now: NOW, freshKeywords }, { precomputedGrowthSources: ['rss'] });

    expect(asked).toEqual(['rss@2026-08-21']);
    expect(repo.candidates.find((c) => c.id === 'fresh')!.is_shortlisted).toBe(true);
    expect(repo.candidates.find((c) => c.id === 'stale')!.is_shortlisted).toBe(false);
    expect(repo.candidates.find((c) => c.id === 'gt')!.is_shortlisted).toBe(true);
  });

  // Review finding 2026-12-21: rank-and-select's own updates bumped updated_at,
  // so after a run whose RSS fetch failed, an earlier-shortlisted fragment row
  // (keyword path, growth 999) looked fresh again on cutover day.
  it('keeps an earlier-shortlisted fragment row out when the latest run wrote no new stories', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      candidate({ id: 'story', source: 'rss', keyword: 'Pomina nộp đơn phá sản', growth_rate: 3, is_shortlisted: true, updated_at: T }),
      candidate({ id: 'fragment', source: 'rss', keyword: 'máy bay đặc biệt vượt', growth_rate: 999, is_shortlisted: true, updated_at: T })
    );
    const freshKeywords = async () => new Set(['Pomina nộp đơn phá sản']);

    await rankAndSelect({ repo, now: NOW, freshKeywords }, { precomputedGrowthSources: ['rss'] });

    expect(repo.candidates.find((c) => c.id === 'fragment')!.is_shortlisted).toBe(false);
    expect(repo.candidates.find((c) => c.id === 'story')!.is_shortlisted).toBe(true);
  });

  it('breaks growth ties by metric_value', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      candidate({ id: 'small', source: 'rss', keyword: 'small', metric_value: 2, growth_rate: 2, updated_at: T }),
      candidate({ id: 'big', source: 'rss', keyword: 'big', metric_value: 5, growth_rate: 2, updated_at: T })
    );

    await rankAndSelect({ repo, now: NOW }, { precomputedGrowthSources: ['rss'], topPerSource: 1 });

    expect(repo.candidates.find((c) => c.id === 'big')!.is_shortlisted).toBe(true);
    expect(repo.candidates.find((c) => c.id === 'small')!.is_shortlisted).toBe(false);
  });
});
});
