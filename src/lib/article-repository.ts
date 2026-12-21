import type { SupabaseClient } from '@supabase/supabase-js';
import type { Article } from '../types';

export interface PendingArticle {
  id: string;
  url: string;
  fetch_attempts: number;
  source_id: string;
  categories: string[];
}

export interface RecentArticleTitle {
  title: string;
  categories: string[];
  url: string;
  snippet: string;
  /** Set by getTitlesBetween, whose callers split articles into time windows. */
  created_at?: string;
}

export interface ArticleRepository {
  upsertArticle(article: Partial<Article>): Promise<{ error: string | null }>;
  /** One write for many articles; rows whose url already exists are skipped. */
  upsertArticles(articles: Partial<Article>[]): Promise<{ error: string | null }>;
  /** Throws if the underlying query fails — a caller should not treat a
   *  thrown error the same as "nothing pending". */
  getPendingArticles(limit: number, maxAttempts: number): Promise<PendingArticle[]>;
  markDone(id: string, fullContent: string, attempts: number, categories: string[]): Promise<{ error: string | null }>;
  markRetryOrFailed(id: string, attempts: number, maxAttempts: number): Promise<{ error: string | null }>;
  getRecentTitles(days: number): Promise<RecentArticleTitle[]>;
  /** Titles of articles created within the given UTC day (YYYY-MM-DD). */
  getTitlesForDate(date: string): Promise<RecentArticleTitle[]>;
  /** Titles of articles created in [start, end), oldest first, with created_at. */
  getTitlesBetween(start: Date, end: Date): Promise<RecentArticleTitle[]>;
}

export class SupabaseArticleRepository implements ArticleRepository {
  constructor(private client: SupabaseClient) {}

  async upsertArticle(article: Partial<Article>) {
    const { error } = await this.client
      .from('articles')
      .upsert(article, { onConflict: 'url', ignoreDuplicates: true });
    return { error: error?.message ?? null };
  }

  async upsertArticles(articles: Partial<Article>[]) {
    if (articles.length === 0) return { error: null };
    const { error } = await this.client
      .from('articles')
      .upsert(articles, { onConflict: 'url', ignoreDuplicates: true });
    return { error: error?.message ?? null };
  }

  async getPendingArticles(limit: number, maxAttempts: number) {
    const { data, error } = await this.client
      .from('articles')
      .select('id, url, fetch_attempts, source_id, categories')
      .eq('content_fetch_status', 'pending')
      .lt('fetch_attempts', maxAttempts)
      .order('created_at', { ascending: true })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []) as PendingArticle[];
  }

  async markDone(id: string, fullContent: string, attempts: number, categories: string[]) {
    const { error } = await this.client
      .from('articles')
      .update({ full_content: fullContent, content_fetch_status: 'done', fetch_attempts: attempts, categories })
      .eq('id', id);
    return { error: error?.message ?? null };
  }

  async markRetryOrFailed(id: string, attempts: number, maxAttempts: number) {
    const { error } = await this.client
      .from('articles')
      .update({
        content_fetch_status: attempts >= maxAttempts ? 'failed' : 'pending',
        fetch_attempts: attempts,
      })
      .eq('id', id);
    return { error: error?.message ?? null };
  }

  async getRecentTitles(days: number) {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    // Supabase-hosted PostgREST applies a project-level "Max rows" cap
    // (commonly 1000 by default) that silently truncates unbounded reads.
    // 5000 is a generous safety net, not a tuned value — this table's
    // keyword-cardinality is already a known follow-up concern separately.
    const { data, error } = await this.client
      .from('articles')
      .select('title, categories, url, snippet')
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(5000);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => ({
      title: row.title as string,
      categories: (row.categories as string[] | null) ?? [],
      url: row.url as string,
      snippet: row.snippet as string,
    }));
  }

  async getTitlesForDate(date: string) {
    const start = new Date(`${date}T00:00:00.000Z`);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const { data, error } = await this.client
      .from('articles')
      .select('title, categories, url, snippet')
      .gte('created_at', start.toISOString())
      .lt('created_at', end.toISOString())
      .order('created_at', { ascending: true })
      .limit(5000);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => ({
      title: row.title as string,
      categories: (row.categories as string[] | null) ?? [],
      url: row.url as string,
      snippet: row.snippet as string,
    }));
  }

  async getTitlesBetween(start: Date, end: Date) {
    // Paged: PostgREST caps a single read (commonly 1000 rows) and 8 days of
    // articles (~3.5k) exceed it.
    const PAGE = 1000;
    const out: RecentArticleTitle[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from('articles')
        .select('title, categories, url, snippet, created_at')
        .gte('created_at', start.toISOString())
        .lt('created_at', end.toISOString())
        .order('created_at', { ascending: true })
        .order('url', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        out.push({
          title: row.title as string,
          categories: (row.categories as string[] | null) ?? [],
          url: row.url as string,
          snippet: (row.snippet as string | null) ?? '',
          created_at: row.created_at as string,
        });
      }
      if ((data?.length ?? 0) < PAGE) break;
    }
    return out;
  }
}
