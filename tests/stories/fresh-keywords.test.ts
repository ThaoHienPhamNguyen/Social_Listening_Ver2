import { describe, it, expect } from 'vitest';
import { latestWriteKeywords } from '../../src/lib/stories/fresh-keywords.js';

const at = (min: number) => new Date(Date.UTC(2026, 11, 21, 8, min)).toISOString();

describe('latestWriteKeywords', () => {
  it('keeps keywords linked within the margin of the newest link', () => {
    const rows = [
      { keyword: 'story A', fetched_at: at(30) },
      { keyword: 'story B', fetched_at: at(28) },
      { keyword: 'fragment', fetched_at: at(0) },
    ];
    expect(latestWriteKeywords(rows, 15 * 60_000)).toEqual(new Set(['story A', 'story B']));
  });

  it('is empty when there are no links', () => {
    expect(latestWriteKeywords([], 15 * 60_000)).toEqual(new Set());
  });

  it('ignores rows without a parseable fetched_at', () => {
    expect(latestWriteKeywords([{ keyword: 'x', fetched_at: null }, { keyword: 'y', fetched_at: at(1) }], 60_000)).toEqual(new Set(['y']));
  });
});
