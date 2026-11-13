import Parser from 'rss-parser';
import type { DiscoverySource } from './discovery-source';
import type { RawCandidate } from '../types';

// Google's own public "Trending now" RSS feed. Replaced the unofficial
// @alkalisummer/google-trends-js scraper on 2026-11-13: that library broke
// silently on 2026-11-05 ("Invalid response format: missing nested JSON" —
// Google changed the internal endpoint it scraped) and had no newer release
// to upgrade to. See docs/superpowers/specs/2026-11-13-google-trends-rss-feed-design.md.
const FEED_URL = 'https://trends.google.com/trending/rss?geo=VN';
const FETCH_TIMEOUT_MS = 15000;

export interface GoogleTrendsItem {
  keyword: string;
  traffic: number;
}

// The feed only gives a rounded, open-ended bucket ("100+", "1000+",
// "20,000+") — the floor of that bucket is the best number available.
export function parseApproxTraffic(value: string | undefined): number {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length > 0 ? Number(digits) : 0;
}

const parser = new Parser<Record<string, never>, { approxTraffic?: string }>({
  customFields: { item: [['ht:approx_traffic', 'approxTraffic']] },
});

export async function parseTrendsRss(xml: string): Promise<GoogleTrendsItem[]> {
  const feed = await parser.parseString(xml);
  return (feed.items ?? []).map((item) => ({
    keyword: item.title ?? '',
    traffic: parseApproxTraffic(item.approxTraffic),
  }));
}

// Google Trends' daily list gives no extra context to tell a specific
// single-word entity ("bitcoin") apart from a hopelessly generic one ("xe",
// "thuế") — verified against a real API pull: relatedKeywords for these
// generic terms is just the term itself, no elaboration, unlike genuinely
// specific trends whose relatedKeywords add real detail (e.g. a player's
// name for a match). There's also no capitalization signal to lean on the
// way RSS/Threads text extraction does. Hand-curated; add more here as they
// show up in production, same maintenance model as keyword-extractor.ts's
// GENERIC_PHRASES.
const GENERIC_SINGLE_WORDS = new Set(['xe', 'lào', 'thuế']);

// The feed carries no growth figure (the old scraper's trafficGrowthRate),
// so growth_rate is left null and rank-and-select.ts computes it from
// candidate_topics' own 7-day history, same as YouTube/RSS.
//
// Google's own trending list doesn't contain duplicates, but our own
// lowercase/trim normalization (below) can still collapse two distinct
// entries into the same keyword. A batch upsert with two rows sharing one
// (source, keyword, date) key fails Postgres's ON CONFLICT clause for the
// WHOLE batch — dedup here, keeping the higher-traffic (stronger-signal)
// entry, before that can ever happen.
export function toRawCandidates(items: GoogleTrendsItem[]): RawCandidate[] {
  const byKeyword = new Map<string, RawCandidate>();
  for (const item of items) {
    const keyword = item.keyword.toLowerCase().trim();
    if (keyword.length === 0 || GENERIC_SINGLE_WORDS.has(keyword)) continue;
    const existing = byKeyword.get(keyword);
    if (existing && existing.metric_value >= item.traffic) continue;
    byKeyword.set(keyword, { keyword, metric_value: item.traffic, growth_rate: null });
  }
  return Array.from(byKeyword.values());
}

async function fetchFeed(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Status code ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timeout);
  }
}

export class GoogleTrendsSource implements DiscoverySource {
  name = 'google_trends' as const;

  constructor(private fetchXml: (url: string) => Promise<string> = fetchFeed) {}

  async fetchCandidates(): Promise<RawCandidate[]> {
    const items = await parseTrendsRss(await this.fetchXml(FEED_URL));
    // The old scraper failed by returning a parse error; a feed that changes
    // shape could instead parse "successfully" into nothing. Treat that as a
    // failure so it shows up in the run's errors instead of a quiet empty day.
    if (items.length === 0) {
      throw new Error('Google Trends RSS feed returned no items');
    }
    return toRawCandidates(items);
  }
}
