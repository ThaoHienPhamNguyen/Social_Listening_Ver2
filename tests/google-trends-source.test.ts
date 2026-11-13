import { describe, it, expect } from 'vitest';
import {
  parseApproxTraffic,
  parseTrendsRss,
  toRawCandidates,
  GoogleTrendsSource,
} from '../src/lib/google-trends-source';

// Trimmed copy of a real https://trends.google.com/trending/rss?geo=VN
// response (fetched 2026-11-13) — same namespaces and element names.
const SAMPLE_FEED = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<rss xmlns:atom="http://www.w3.org/2005/Atom" xmlns:ht="https://trends.google.com/trending/rss" version="2.0">
  <channel>
    <title>Daily Search Trends</title>
    <item>
      <title>ai là triệu phú</title>
      <ht:approx_traffic>100+</ht:approx_traffic>
      <description/>
      <pubDate>Thu, 12 Nov 2026 20:20:00 -0800</pubDate>
      <ht:news_item>
        <ht:news_item_title>Ai là triệu phú tuyển người chơi trên khắp cả nước</ht:news_item_title>
      </ht:news_item>
    </item>
    <item>
      <title>Minh Hằng</title>
      <ht:approx_traffic>1000+</ht:approx_traffic>
      <description/>
    </item>
  </channel>
</rss>`;

describe('parseApproxTraffic', () => {
  it('parses the feed\'s "N+" approximate traffic figure into a number', () => {
    expect(parseApproxTraffic('100+')).toBe(100);
    expect(parseApproxTraffic('1000+')).toBe(1000);
  });

  it('ignores thousands separators', () => {
    expect(parseApproxTraffic('20,000+')).toBe(20000);
    expect(parseApproxTraffic('20.000+')).toBe(20000);
  });

  it('returns 0 for a missing or non-numeric value', () => {
    expect(parseApproxTraffic(undefined)).toBe(0);
    expect(parseApproxTraffic('')).toBe(0);
  });
});

describe('parseTrendsRss', () => {
  it('extracts each item\'s title and approximate traffic', async () => {
    expect(await parseTrendsRss(SAMPLE_FEED)).toEqual([
      { keyword: 'ai là triệu phú', traffic: 100 },
      { keyword: 'Minh Hằng', traffic: 1000 },
    ]);
  });
});

describe('toRawCandidates', () => {
  it('maps each item to a RawCandidate with a lowercase/trimmed keyword and growth_rate left null for rank-and-select to compute', () => {
    const result = toRawCandidates([{ keyword: '  Bitcoin  ', traffic: 5000 }]);
    expect(result).toEqual([{ keyword: 'bitcoin', metric_value: 5000, growth_rate: null }]);
  });

  it('drops a known-generic single word ("xe") that Google Trends gives no extra context for', () => {
    expect(toRawCandidates([{ keyword: 'Xe', traffic: 10000 }])).toEqual([]);
  });

  it('keeps a specific single-word entity that is not on the generic list', () => {
    const result = toRawCandidates([{ keyword: 'Bitcoin', traffic: 5000 }]);
    expect(result).toHaveLength(1);
    expect(result[0].keyword).toBe('bitcoin');
  });

  it('drops an item whose title is blank', () => {
    expect(toRawCandidates([{ keyword: '   ', traffic: 100 }])).toEqual([]);
  });

  it('deduplicates items whose keyword collides after lowercase/trim normalization, keeping the higher-traffic one', () => {
    // A bulk upsert of a batch containing two rows with the same
    // (source, keyword, date) key fails Postgres's ON CONFLICT clause for the
    // WHOLE batch — dedup here before that can ever happen.
    const result = toRawCandidates([
      { keyword: 'Bitcoin', traffic: 100 },
      { keyword: '  bitcoin', traffic: 9000 },
    ]);
    expect(result).toEqual([{ keyword: 'bitcoin', metric_value: 9000, growth_rate: null }]);
  });
});

describe('GoogleTrendsSource', () => {
  it('fetches the VN trending RSS feed and returns candidates from it', async () => {
    const requested: string[] = [];
    const source = new GoogleTrendsSource(async (url) => {
      requested.push(url);
      return SAMPLE_FEED;
    });

    const candidates = await source.fetchCandidates();

    expect(requested).toEqual(['https://trends.google.com/trending/rss?geo=VN']);
    expect(candidates).toEqual([
      { keyword: 'ai là triệu phú', metric_value: 100, growth_rate: null },
      { keyword: 'minh hằng', metric_value: 1000, growth_rate: null },
    ]);
  });

  it('throws when the feed parses but contains no items, so a silent format change surfaces as a source error instead of an empty day', async () => {
    const empty = SAMPLE_FEED.replace(/<item>[\s\S]*<\/item>/, '');
    const source = new GoogleTrendsSource(async () => empty);

    await expect(source.fetchCandidates()).rejects.toThrow(/no items/);
  });

  it('propagates a fetch failure', async () => {
    const source = new GoogleTrendsSource(async () => {
      throw new Error('Status code 429');
    });

    await expect(source.fetchCandidates()).rejects.toThrow('Status code 429');
  });
});
