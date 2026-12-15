import { describe, it, expect, vi, afterEach } from 'vitest';
import { YouTubeTrendingSource, mergeCandidates } from '../src/lib/youtube-source';
import type { YouTubeSearchClient } from '../src/lib/youtube-search-client';
import type { RawCandidate } from '../src/types';
import { quietConsole } from './fakes/quiet-console';

quietConsole();

afterEach(() => {
  vi.unstubAllGlobals();
});

// The generic mostPopular chart was dropped on 2026-12-14 (mostly foreign
// music, games and kids' content, unrelated to the 3 tracked sectors); the
// source must not touch the network itself any more.
function forbidDirectFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('YouTubeTrendingSource must not call fetch directly');
    })
  );
}

describe('mergeCandidates', () => {
  it('sums metric_value and unions knownCategories when the same keyword appears in both lists', () => {
    const a: RawCandidate[] = [
      { keyword: 'vàng', metric_value: 100, growth_rate: null, knownCategories: ['tai_chinh'] },
    ];
    const b: RawCandidate[] = [
      { keyword: 'vàng', metric_value: 50, growth_rate: null, knownCategories: ['giai_tri'] },
    ];

    const result = mergeCandidates(a, b);

    expect(result).toHaveLength(1);
    expect(result[0].metric_value).toBe(150);
    expect(new Set(result[0].knownCategories)).toEqual(new Set(['tai_chinh', 'giai_tri']));
  });

  it('keeps a keyword that appears in only one list, normalizing knownCategories to an empty array', () => {
    const a: RawCandidate[] = [{ keyword: 'bitcoin', metric_value: 10, growth_rate: null }];
    const result = mergeCandidates(a, []);
    expect(result).toEqual([{ keyword: 'bitcoin', metric_value: 10, growth_rate: null, knownCategories: [] }]);
  });

  it('caps the merged result to 200 keywords', () => {
    const a: RawCandidate[] = Array.from({ length: 150 }, (_, i) => ({
      keyword: `a${i}`, metric_value: 300 - i, growth_rate: null,
    }));
    const b: RawCandidate[] = Array.from({ length: 150 }, (_, i) => ({
      keyword: `b${i}`, metric_value: 200 - i, growth_rate: null,
    }));
    const result = mergeCandidates(a, b);
    expect(result.length).toBeLessThanOrEqual(200);
  });
});

describe('YouTubeTrendingSource', () => {
  it('uses only the seeded searches, stamping each candidate with its seed category', async () => {
    forbidDirectFetch();
    const searchClient: YouTubeSearchClient = {
      searchByKeyword: async (keyword) =>
        keyword === 'chứng khoán'
          ? [{ snippet: { title: 'Cổ phiếu ngân hàng tăng', tags: ['cổ phiếu'] }, statistics: { viewCount: '500' } }]
          : [],
    };
    const source = new YouTubeTrendingSource(searchClient);

    const candidates = await source.fetchCandidates();

    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) expect(c.knownCategories).toEqual(['tai_chinh']);
  });

  it('calls searchByKeyword once per configured seed keyword across all 3 categories', async () => {
    forbidDirectFetch();
    const calls: string[] = [];
    const searchClient: YouTubeSearchClient = {
      searchByKeyword: async (keyword) => {
        calls.push(keyword);
        return [];
      },
    };
    const source = new YouTubeTrendingSource(searchClient);

    await source.fetchCandidates();

    expect(calls).toHaveLength(6); // 2 seeds × 3 categories
  });

  it('keeps other seeds when one seed keyword throws', async () => {
    forbidDirectFetch();
    const searchClient: YouTubeSearchClient = {
      searchByKeyword: async (keyword) => {
        if (keyword === 'chứng khoán') throw new Error('YouTube API request failed: 500');
        return keyword === 'tài chính'
          ? [{ snippet: { title: 'Lãi suất tiết kiệm', tags: ['lãi suất'] }, statistics: { viewCount: '500' } }]
          : [];
      },
    };
    const source = new YouTubeTrendingSource(searchClient);

    const candidates = await source.fetchCandidates();

    expect(candidates.find((c) => c.keyword === 'lãi suất')).toBeDefined();
  });

  // Production 2026-12-14/15: a "du lịch" search returned viral skits ("bạn thân
  // khác giới", "tổng tài khóa thẻ") whose channel descriptions mention travel.
  it('keeps a seeded video only if its title matches the seed category', async () => {
    forbidDirectFetch();
    const searchClient: YouTubeSearchClient = {
      searchByKeyword: async (keyword) =>
        keyword === 'du lịch'
          ? [
              { snippet: { title: 'Bạn thân khác giới, cưới đòi hoãn', description: 'Kênh hài, du lịch, review #dulich' }, statistics: { viewCount: '900' } },
              { snippet: { title: 'Một ngày làm hướng dẫn viên du lịch' }, statistics: { viewCount: '100' } },
              { snippet: { title: 'Lục Xuân: thành phố một con đường', description: 'Khám phá điểm đến mới ở Vân Nam' }, statistics: { viewCount: '50' } },
            ]
          : [],
    };
    const run = vi.fn(async (_s: string, texts: string[]) => ({
      topicsPerText: texts.map((t) => [t.toLowerCase()]),
      tier: 'full' as const,
    }));
    const source = new YouTubeTrendingSource(searchClient, { run });

    await source.fetchCandidates();

    expect(run.mock.calls[0][1]).toEqual(['Một ngày làm hướng dẫn viên du lịch']);
  });

  it('does not count "vàng" as finance in sao vàng / nhạc vàng titles', async () => {
    forbidDirectFetch();
    const searchClient: YouTubeSearchClient = {
      searchByKeyword: async (keyword) =>
        keyword === 'tài chính'
          ? [
              { snippet: { title: 'Tăng vì sao vàng của làng hài' }, statistics: { viewCount: '900' } },
              { snippet: { title: 'Nhạc vàng bolero tuyển chọn' }, statistics: { viewCount: '800' } },
              { snippet: { title: 'Giá vàng hôm nay tăng mạnh' }, statistics: { viewCount: '100' } },
            ]
          : [],
    };
    const run = vi.fn(async (_s: string, texts: string[]) => ({
      topicsPerText: texts.map((t) => [t.toLowerCase()]),
      tier: 'full' as const,
    }));
    const source = new YouTubeTrendingSource(searchClient, { run });

    await source.fetchCandidates();

    expect(run.mock.calls[0][1]).toEqual(['Giá vàng hôm nay tăng mạnh']);
  });

  it('drops videos whose title is not Vietnamese', async () => {
    forbidDirectFetch();
    const searchClient: YouTubeSearchClient = {
      searchByKeyword: async (keyword) =>
        keyword === 'âm nhạc'
          ? [{ snippet: { title: 'Meri Maa | Farmani Naaz', tags: ['meri maa'] }, statistics: { viewCount: '9999' } }]
          : [],
    };
    const source = new YouTubeTrendingSource(searchClient);

    expect(await source.fetchCandidates()).toEqual([]);
  });
});

describe('YouTubeTrendingSource with pipeline', () => {
  it('runs the pipeline once over cleaned Vietnamese titles only (no tags) and keeps seed categories', async () => {
    forbidDirectFetch();
    const searchClient: YouTubeSearchClient = {
      searchByKeyword: async (keyword) => {
        if (keyword === 'chứng khoán') throw new Error('boom');
        if (keyword === 'tài chính') {
          return [
            { snippet: { title: 'Giá vàng hôm nay (Official MV)', tags: ['c'] }, statistics: { viewCount: '50' } },
            { snippet: { title: 'GTA 6 without breaking any laws', tags: ['gta'] }, statistics: { viewCount: '99' } },
          ];
        }
        return keyword === 'du lịch'
          ? [{ snippet: { title: 'Du lịch Đà Nẵng' }, statistics: { viewCount: '10' } }]
          : [];
      },
    };
    const run = vi.fn(async (_s: string, texts: string[]) => ({
      topicsPerText: texts.map((t) => [t.split('|')[0].trim().toLowerCase()]),
      tier: 'full' as const,
    }));
    const source = new YouTubeTrendingSource(searchClient, { run });

    const candidates = await source.fetchCandidates();

    expect(console.log).toHaveBeenCalledWith('YouTube keyword pipeline tier: full');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toBe('youtube');
    const texts = run.mock.calls[0][1];
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain('Giá vàng hôm nay');
    expect(texts[0]).toContain('Official MV'); // format words kept in the title
    expect(texts[0]).not.toMatch(/[()]|\bc\b/); // brackets broken up, tags not used
    expect(texts[1]).toBe('Du lịch Đà Nẵng');
    expect(candidates.find((c) => c.keyword === 'giá vàng hôm nay')?.knownCategories).toEqual(['tai_chinh']);
    expect(candidates.find((c) => c.keyword === 'du lịch đà nẵng')?.knownCategories).toEqual(['du_lich']);
  });

  it('drops topics made only of video-format words but keeps format words next to a name', async () => {
    forbidDirectFetch();
    const searchClient: YouTubeSearchClient = {
      searchByKeyword: async (keyword) =>
        keyword === 'âm nhạc'
          ? [{ snippet: { title: 'Ca sĩ Sơn Tùng ra mắt teaser' }, statistics: { viewCount: '100' } }]
          : [],
    };
    const run = vi.fn(async () => ({
      topicsPerText: [['official mv', 'sơn tùng teaser', 'music video']],
      tier: 'full' as const,
    }));
    const source = new YouTubeTrendingSource(searchClient, { run });

    const keywords = (await source.fetchCandidates()).map((c) => c.keyword);

    expect(keywords).toEqual(['sơn tùng teaser']);
  });
});
