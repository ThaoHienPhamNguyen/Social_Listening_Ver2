import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseCandidateTopicsReader } from '../lib/candidate-topics-reader';

// Records every query-builder call; awaiting the builder resolves to an empty page.
function recordingClient() {
  const calls: { method: string; args: unknown[] }[][] = [];
  const client = {
    from(table: string) {
      const chain: { method: string; args: unknown[] }[] = [{ method: 'from', args: [table] }];
      calls.push(chain);
      const builder: Record<string, unknown> = new Proxy(
        {},
        {
          get(_t, prop: string) {
            if (prop === 'then') {
              return (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
            }
            return (...args: unknown[]) => {
              chain.push({ method: prop, args });
              return builder;
            };
          },
        }
      );
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

// YouTube was paused on 2026-12-21; its old rows must not reach any page.
describe('SupabaseCandidateTopicsReader', () => {
  it('excludes YouTube rows from every query', async () => {
    const { client, calls } = recordingClient();
    const reader = new SupabaseCandidateTopicsReader(client);

    await reader.getLatestDate();
    await reader.getCandidatesForDate('2026-12-21');
    await reader.getHistoryForKeyword('giá vàng', '2026-12-14', '2026-12-22');
    await reader.getShortlistedForDateRange('tai_chinh', '2026-12-14', '2026-12-22');

    expect(calls).toHaveLength(4);
    for (const chain of calls) {
      expect(chain).toContainEqual({ method: 'not', args: ['source', 'in', '(youtube)'] });
    }
  });
});
