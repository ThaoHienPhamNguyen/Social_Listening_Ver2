import type { SupabaseClient } from '@supabase/supabase-js';
import type { TopicArticleData } from '../types';
import { latestWriteKeywords } from './stories/fresh-keywords';

export interface TopicArticleDataRepository {
  upsertLinks(rows: Partial<TopicArticleData>[]): Promise<{ error: string | null; count: number }>;
  getArticlesForDate(date: string): Promise<TopicArticleData[]>;
  /** Keywords whose links on `date` came from the latest write (fetched_at within marginMs of the newest). */
  getLatestWriteKeywords(source: string, date: string, marginMs: number): Promise<Set<string>>;
}

export class SupabaseTopicArticleDataRepository implements TopicArticleDataRepository {
  constructor(private client: SupabaseClient) {}

  async upsertLinks(rows: Partial<TopicArticleData>[]) {
    if (rows.length === 0) return { error: null, count: 0 };
    const { error } = await this.client
      .from('topic_article_data')
      .upsert(rows, { onConflict: 'source,keyword,article_url' });
    return { error: error?.message ?? null, count: error ? 0 : rows.length };
  }

  async getArticlesForDate(date: string) {
    const { data, error } = await this.client
      .from('topic_article_data')
      .select('*')
      .eq('date', date)
      .limit(5000);
    if (error) throw new Error(error.message);
    return (data ?? []) as TopicArticleData[];
  }

  async getLatestWriteKeywords(source: string, date: string, marginMs: number) {
    const PAGE = 1000;
    const rows: { keyword: string; fetched_at: string | null }[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client
        .from('topic_article_data')
        .select('keyword, fetched_at, id')
        .eq('source', source)
        .eq('date', date)
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      rows.push(...((data ?? []) as { keyword: string; fetched_at: string | null }[]));
      if ((data?.length ?? 0) < PAGE) break;
    }
    return latestWriteKeywords(rows, marginMs);
  }
}
