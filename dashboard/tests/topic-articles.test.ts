import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTopicArticles } from '../lib/topic-articles';

function fakeClient(rows: unknown[], calls: { method: string; args: unknown[] }[] = []): SupabaseClient {
  const builder: Record<string, unknown> = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
        return (...args: unknown[]) => {
          calls.push({ method: prop, args });
          return builder;
        };
      },
    }
  );
  return { from: () => builder } as unknown as SupabaseClient;
}

describe('getTopicArticles', () => {
  it('lists the RSS articles behind a topic, newest first, once each, with the newspaper', async () => {
    const calls: { method: string; args: unknown[] }[] = [];
    const rows = [
      { article_title: 'Avengers thu 100 tỷ', article_url: 'https://tuoitre.vn/a', date: '2026-12-21', fetched_at: '2026-12-21T07:50:00Z' },
      { article_title: 'Avengers thu 100 tỷ', article_url: 'https://tuoitre.vn/a', date: '2026-12-21', fetched_at: '2026-12-21T04:03:00Z' },
      { article_title: ' Avengers bị chê ', article_url: 'https://www.vnexpress.net/b', date: '2026-12-20', fetched_at: '2026-12-20T18:24:00Z' },
    ];
    const out = await getTopicArticles(fakeClient(rows, calls), 'Avengers: Doomsday', '2026-12-21');
    expect(out).toEqual([
      { title: 'Avengers thu 100 tỷ', url: 'https://tuoitre.vn/a', paper: 'tuoitre.vn', date: '2026-12-21' },
      { title: 'Avengers bị chê', url: 'https://www.vnexpress.net/b', paper: 'vnexpress.net', date: '2026-12-20' },
    ]);
    expect(calls).toContainEqual({ method: 'eq', args: ['source', 'rss'] });
    expect(calls).toContainEqual({ method: 'eq', args: ['keyword', 'Avengers: Doomsday'] });
    expect(calls).toContainEqual({ method: 'gte', args: ['date', '2026-12-15'] });
    expect(calls).toContainEqual({ method: 'lte', args: ['date', '2026-12-21'] });
  });

  it('returns nothing for a keyword without articles (Google Trends)', async () => {
    expect(await getTopicArticles(fakeClient([]), 'giá vàng', '2026-12-21')).toEqual([]);
  });
});
