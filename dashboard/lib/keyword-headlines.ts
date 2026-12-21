import type { SupabaseClient } from '@supabase/supabase-js';

// RSS keywords are short phrases cut from headlines ("máy bay đặc biệt vượt",
// "hết hạn"), which read as fragments on their own (user feedback 2026-12-21:
// "tôi không ngại nó là 1 câu dài"). The dashboard shows the headline of an
// article behind the keyword instead. The keyword itself stays the stored key,
// so day-to-day growth and topic links are unchanged.

const words = (title: string): Set<string> =>
  new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));

// The title sharing the most words with the keyword's other titles is the one
// that best states what they have in common; ties go to the shorter title.
export function pickHeadline(titles: string[]): string | null {
  const unique = [...new Set(titles.map((t) => t.trim()).filter(Boolean))];
  if (unique.length === 0) return null;
  const sets = unique.map(words);
  let best = 0;
  let bestScore = -1;
  unique.forEach((title, i) => {
    let score = 0;
    sets.forEach((other, j) => {
      if (i === j) return;
      for (const w of sets[i]) if (other.has(w)) score++;
    });
    if (score > bestScore || (score === bestScore && title.length < unique[best].length)) {
      best = i;
      bestScore = score;
    }
  });
  return unique[best];
}

export interface KeywordLabel {
  keyword: string;
  // Headline to show; null when the keyword has no linked article (e.g. a
  // Google Trends search term, which already reads as a full query).
  headline: string | null;
}

// Pairs each keyword with its headline and drops keywords whose headline is
// already shown (several fragments often come from one article).
export function labelKeywords(keywords: string[], headlines: Map<string, string>, limit: number): KeywordLabel[] {
  const seen = new Set<string>();
  const out: KeywordLabel[] = [];
  for (const keyword of keywords) {
    const headline = headlines.get(keyword) ?? null;
    const shown = headline ?? keyword;
    if (seen.has(shown)) continue;
    seen.add(shown);
    out.push({ keyword, headline });
    if (out.length >= limit) break;
  }
  return out;
}

// Article titles linked to the keywords within [startDate, endDateExclusive),
// reduced to one headline per keyword.
export async function getKeywordHeadlines(
  client: SupabaseClient,
  keywords: string[],
  startDate: string,
  endDateExclusive: string
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (keywords.length === 0) return result;
  const { data, error } = await client
    .from('topic_article_data')
    .select('keyword, article_title')
    .eq('source', 'rss')
    .in('keyword', keywords)
    .gte('date', startDate)
    .lt('date', endDateExclusive)
    .limit(1000);
  if (error) throw new Error(`Failed to read topic_article_data: ${error.message}`);
  const titles = new Map<string, string[]>();
  for (const row of (data ?? []) as { keyword: string; article_title: string }[]) {
    const list = titles.get(row.keyword) ?? [];
    list.push(row.article_title);
    titles.set(row.keyword, list);
  }
  const norm = (s: string) => s.trim().toLowerCase();
  for (const [keyword, list] of titles) {
    // An RSS story's name is already one of its headlines (RSS_TOPICS=stories):
    // show it as-is rather than swapping in a sibling title.
    // A big topic's name ("Avengers: Doomsday", "Hậu Hoàng") is written with
    // capitals too; old keyword fragments were stored lower case.
    if (keyword !== keyword.toLowerCase() || list.some((t) => norm(t) === norm(keyword))) {
      result.set(keyword, keyword);
      continue;
    }
    const headline = pickHeadline(list);
    if (headline) result.set(keyword, headline);
  }
  return result;
}
