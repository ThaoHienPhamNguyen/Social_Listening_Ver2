import type { SupabaseClient } from '@supabase/supabase-js';

// The articles behind an RSS story or big topic, for its detail page: a big
// topic row shows only a name ("Avengers: Doomsday"), the full headlines are
// read here (user request 2026-12-21).

export interface TopicArticle {
  title: string;
  url: string;
  /** Newspaper domain, e.g. "tuoitre.vn". */
  paper: string;
  date: string;
}

const DAYS = 7;
const MAX_ROWS = 200;

function paperOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function minusDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Articles linked to the keyword in the 7 days up to latestDate, newest first, one per URL. */
export async function getTopicArticles(
  client: SupabaseClient,
  keyword: string,
  latestDate: string
): Promise<TopicArticle[]> {
  const { data, error } = await client
    .from('topic_article_data')
    .select('article_title, article_url, date, fetched_at')
    .eq('source', 'rss')
    .eq('keyword', keyword)
    .gte('date', minusDays(latestDate, DAYS - 1))
    .lte('date', latestDate)
    .order('fetched_at', { ascending: false })
    .limit(MAX_ROWS);
  if (error) throw new Error(`Failed to read topic_article_data: ${error.message}`);
  const seen = new Set<string>();
  const out: TopicArticle[] = [];
  for (const row of (data ?? []) as { article_title: string; article_url: string; date: string }[]) {
    if (seen.has(row.article_url)) continue;
    seen.add(row.article_url);
    out.push({ title: row.article_title.trim(), url: row.article_url, paper: paperOf(row.article_url), date: row.date });
  }
  return out;
}
