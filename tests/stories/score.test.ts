import { describe, it, expect } from 'vitest';
import { assignNames, baselinePapers, storyGrowth, type ArticleWindow } from '../../src/lib/stories/score.js';
import type { Story, StoryArticle } from '../../src/lib/stories/cluster.js';

function at(cos: number, dims = 4, a = 0, b = 1): Float32Array {
  const v = new Float32Array(dims);
  v[a] = cos;
  v[b] = Math.sqrt(1 - cos * cos);
  return v;
}
const art = (title: string, url: string): StoryArticle => ({ title, url, categories: [], snippet: '' });
const empty: ArticleWindow = { articles: [], vectors: [] };
const story = (label: string, centroid: Float32Array, memberTitles: string[] = [label]): Story & { memberTitles: string[] } => ({
  members: memberTitles.map((_, i) => i),
  papers: 2,
  centroid,
  label,
  categories: [],
  memberTitles,
});

describe('baselinePapers', () => {
  const c = at(1);

  it('baseline averages papers over windows, empty windows count zero', () => {
    const w1: ArticleWindow = {
      articles: [art('a', 'https://vnexpress.net/1'), art('b', 'https://tuoitre.vn/2')],
      vectors: [at(0.99), at(0.97)],
    };
    const w2: ArticleWindow = {
      articles: [art('c', 'https://vnexpress.net/3'), art('d', 'https://vnexpress.net/4'), art('e', 'https://tuoitre.vn/5')],
      vectors: [at(0.99), at(0.98), at(0.97)],
    };
    expect(baselinePapers(c, [w1, w2, empty, empty, empty, empty, empty])).toBeCloseTo(4 / 7);
  });

  it('ignores non-matching articles in a window', () => {
    const w: ArticleWindow = { articles: [art('a', 'https://vnexpress.net/1')], vectors: [at(0.5)] };
    expect(baselinePapers(c, [w])).toBe(0);
  });

  it('is 0 with no windows', () => {
    expect(baselinePapers(c, [])).toBe(0);
  });
});

describe('storyGrowth', () => {
  it('is the rise in papers over a baseline floored at 1', () => {
    expect(storyGrowth(5, 0)).toBe(5);
    expect(storyGrowth(3, 4.5)).toBeCloseTo((3 - 4.5) / 4.5);
    expect(storyGrowth(2, 0.5)).toBe(1.5);
  });
});

describe('assignNames', () => {
  it('reuses the closest stored name', () => {
    const s = story('today label', at(1));
    expect(assignNames([s], [{ name: 'A', vector: at(0.95) }, { name: 'B', vector: at(0.93) }], [s.memberTitles])).toEqual(['A']);
  });

  it('keeps the label when no stored name is close enough', () => {
    const s = story('today label', at(1));
    expect(assignNames([s], [{ name: 'A', vector: at(0.5) }], [s.memberTitles])).toEqual(['today label']);
  });

  it('a stored name is used by one story only', () => {
    const s1 = story('one', at(1));
    const s2 = story('two', at(0.99));
    const names = assignNames([s1, s2], [{ name: 'A', vector: at(0.98) }], [s1.memberTitles, s2.memberTitles]);
    expect(names.filter((n) => n === 'A')).toHaveLength(1);
    expect(names).toContain('one');
  });

  it('assigns distinct names', () => {
    const s1 = story('Same', at(1, 4, 0, 1), ['Same', 'Other one']);
    const s2 = story('Same', at(1, 4, 2, 3), ['Same', 'Other two']);
    const names = assignNames([s1, s2], [], [s1.memberTitles, s2.memberTitles]);
    expect(new Set(names).size).toBe(2);
    expect(names[0]).toBe('Same');
    expect(names[1]).toBe('Other two');
  });
});
