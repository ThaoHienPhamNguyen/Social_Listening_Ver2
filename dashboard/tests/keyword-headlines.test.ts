import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getKeywordHeadlines, labelKeywords, pickHeadline } from '../lib/keyword-headlines';

describe('pickHeadline', () => {
  it('returns null for no titles', () => {
    expect(pickHeadline([])).toBeNull();
  });

  it('picks the title sharing the most words with the others', () => {
    expect(
      pickHeadline([
        'Giá vàng hôm nay',
        'Giá vàng thế giới giảm mạnh, vàng trong nước giảm theo',
        'Vàng thế giới giảm mạnh phiên đầu tuần',
      ])
    ).toBe('Giá vàng thế giới giảm mạnh, vàng trong nước giảm theo');
  });

  it('breaks ties with the shorter title', () => {
    expect(pickHeadline(['Một tiêu đề khá dài', 'Ngắn gọn'])).toBe('Ngắn gọn');
  });
});

describe('labelKeywords', () => {
  it('shows the headline and falls back to the keyword', () => {
    const headlines = new Map([['máy bay đặc biệt vượt', 'Máy bay đặc biệt vượt Thái Bình Dương']]);
    expect(labelKeywords(['máy bay đặc biệt vượt', 'giá vàng'], headlines, 8)).toEqual([
      { keyword: 'máy bay đặc biệt vượt', headline: 'Máy bay đặc biệt vượt Thái Bình Dương' },
      { keyword: 'giá vàng', headline: null },
    ]);
  });

  it('drops keywords whose headline is already shown and respects the limit', () => {
    const title = 'Trời rét làm mâm cơm có món này, thịt mềm tan';
    const headlines = new Map([
      ['làm mâm cơm', title],
      ['thịt mềm tan', title],
    ]);
    expect(labelKeywords(['làm mâm cơm', 'thịt mềm tan', 'a', 'b'], headlines, 2)).toEqual([
      { keyword: 'làm mâm cơm', headline: title },
      { keyword: 'a', headline: null },
    ]);
  });
});

describe('getKeywordHeadlines', () => {
  it('reads RSS titles for the keywords in the date window', async () => {
    const calls: { method: string; args: unknown[] }[] = [];
    const rows = [
      { keyword: 'hết hạn', article_title: 'Thẻ ATM hết hạn: ngân hàng nhắc khách đổi thẻ' },
      { keyword: 'hết hạn', article_title: 'Hàng triệu thẻ ATM hết hạn trong tháng 12' },
    ];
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
    const client = { from: () => builder } as unknown as SupabaseClient;

    const result = await getKeywordHeadlines(client, ['hết hạn'], '2026-12-20', '2026-12-21');

    expect(result.get('hết hạn')).toBe('Hàng triệu thẻ ATM hết hạn trong tháng 12');
    expect(calls).toContainEqual({ method: 'eq', args: ['source', 'rss'] });
    expect(calls).toContainEqual({ method: 'in', args: ['keyword', ['hết hạn']] });
    expect(calls).toContainEqual({ method: 'gte', args: ['date', '2026-12-20'] });
    expect(calls).toContainEqual({ method: 'lt', args: ['date', '2026-12-21'] });
  });

  it('keeps a story name that is one of its own titles', async () => {
    const name = 'Pomina bị chủ nợ nộp đơn yêu cầu mở thủ tục phá sản';
    const rows = [
      { keyword: name, article_title: 'Bị Thép Nam Sơn nộp đơn yêu cầu mở thủ tục phá sản, Pomina đang làm ăn ra sao?' },
      { keyword: name, article_title: ' pomina bị chủ nợ nộp đơn yêu cầu mở thủ tục phá sản ' },
      { keyword: name, article_title: 'Pomina bị nộp đơn yêu cầu phá sản' },
    ];
    const builder: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
          return () => builder;
        },
      }
    );
    const client = { from: () => builder } as unknown as SupabaseClient;

    const result = await getKeywordHeadlines(client, [name], '2026-12-20', '2026-12-21');

    expect(result.get(name)).toBe(name);
  });

  it('skips the query when there are no keywords', async () => {
    const client = { from: () => { throw new Error('should not query'); } } as unknown as SupabaseClient;
    expect((await getKeywordHeadlines(client, [], '2026-12-20', '2026-12-21')).size).toBe(0);
  });
});

describe('getKeywordHeadlines with big topic names', () => {
  it('shows a capitalized topic name as-is', async () => {
    const rows = [
      { keyword: 'Avengers: Doomsday', article_title: 'Avengers: Doomsday vượt 100 tỉ đồng doanh thu mở màn' },
      { keyword: 'Avengers: Doomsday', article_title: "'Avengers: Doomsday', bước hụt của Marvel" },
    ];
    const builder: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
          return () => builder;
        },
      }
    );
    const client = { from: () => builder } as unknown as SupabaseClient;
    const result = await getKeywordHeadlines(client, ['Avengers: Doomsday'], '2026-12-21', '2026-12-22');
    expect(result.get('Avengers: Doomsday')).toBe('Avengers: Doomsday');
  });
});
