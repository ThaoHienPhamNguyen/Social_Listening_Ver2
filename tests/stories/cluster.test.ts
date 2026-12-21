import { describe, it, expect } from 'vitest';
import { publisherOf } from '../../src/lib/stories/publisher.js';
import { clusterStories, dedupeArticles, type StoryArticle } from '../../src/lib/stories/cluster.js';

// Unit vector at angle θ in the plane of axes (a, b): cosine between
// at(0) and at(θ) on the same axes is cos θ.
function at(cos: number, dims = 4, a = 0, b = 1): Float32Array {
  const v = new Float32Array(dims);
  v[a] = cos;
  v[b] = Math.sqrt(1 - cos * cos);
  return v;
}

const art = (title: string, url: string, categories: string[] = []): StoryArticle => ({
  title,
  url,
  categories,
  snippet: '',
});

describe('publisherOf', () => {
  it('returns the registrable domain without www', () => {
    expect(publisherOf('https://www.vnexpress.net/a.html')).toBe('vnexpress.net');
    expect(publisherOf('https://tuoitre.vn/b')).toBe('tuoitre.vn');
    expect(publisherOf('https://thanhnien.vn/x')).toBe('thanhnien.vn');
  });

  it('treats one paper on several domains as one paper', () => {
    expect(publisherOf('https://lifestyle.zingnews.vn/a.html')).toBe('znews.vn');
    expect(publisherOf('https://znews.vn/b.html')).toBe('znews.vn');
  });

  it('keeps .com.vn papers apart', () => {
    expect(publisherOf('https://dantri.com.vn/a.htm')).toBe('dantri.com.vn');
    expect(publisherOf('https://nld.com.vn/b.htm')).toBe('nld.com.vn');
  });

  it('publisherOf falls back to the raw string when the URL does not parse', () => {
    expect(publisherOf('not a url')).toBe('not a url');
  });
});

describe('dedupeArticles', () => {
  it('dedupes same-paper titles and decodes/trims titles', () => {
    const out = dedupeArticles([
      art('Giá vàng tăng', 'https://vnexpress.net/1'),
      art('Giá vàng tăng', 'https://vnexpress.net/2'),
      art(' Giá vàng &amp; USD ', 'https://tuoitre.vn/3'),
    ]);
    expect(out.map((a) => a.title)).toEqual(['Giá vàng tăng', 'Giá vàng & USD']);
  });
});

describe('clusterStories', () => {
  const base = at(1);

  it('links strongly similar titles from two papers', () => {
    const arts = [art('A', 'https://vnexpress.net/1'), art('B', 'https://tuoitre.vn/2')];
    const stories = clusterStories(arts, [base, at(0.95)], [[], []]);
    expect(stories).toHaveLength(1);
    expect(stories[0].papers).toBe(2);
    expect(stories[0].members.sort()).toEqual([0, 1]);
  });

  it('drops a story from one paper only', () => {
    const arts = [art('A', 'https://vnexpress.net/1'), art('B', 'https://vnexpress.net/2')];
    expect(clusterStories(arts, [base, at(0.95)], [[], []])).toEqual([]);
  });

  it('needs an anchor between 0.87 and 0.92', () => {
    const arts = [art('A', 'https://vnexpress.net/1'), art('B', 'https://tuoitre.vn/2')];
    expect(clusterStories(arts, [base, at(0.89)], [[], []])).toEqual([]);
    expect(clusterStories(arts, [base, at(0.89)], [['pomina'], ['pomina']])).toHaveLength(1);
    expect(clusterStories(arts, [base, at(0.8)], [['pomina'], ['pomina']])).toEqual([]);
  });

  it('labels with the member closest to the centroid', () => {
    // middle vector sits between the other two
    const arts = [
      art('Left', 'https://vnexpress.net/1'),
      art('Middle', 'https://tuoitre.vn/2'),
      art('Right', 'https://thanhnien.vn/3'),
    ];
    const left = at(Math.cos(-0.25));
    left[1] = -left[1];
    const stories = clusterStories(arts, [left, base, at(Math.cos(0.25))], [[], [], []]);
    expect(stories).toHaveLength(1);
    expect(stories[0].label).toBe('Middle');
  });

  it('takes the majority category, keeping ties', () => {
    const three = [
      art('A', 'https://vnexpress.net/1', ['tai_chinh']),
      art('B', 'https://tuoitre.vn/2', ['tai_chinh']),
      art('C', 'https://thanhnien.vn/3', ['du_lich']),
    ];
    expect(clusterStories(three, [base, at(0.99), at(0.98)], [[], [], []])[0].categories).toEqual(['tai_chinh']);

    const tie = [art('A', 'https://vnexpress.net/1', ['tai_chinh']), art('B', 'https://tuoitre.vn/2', ['du_lich'])];
    expect(clusterStories(tie, [base, at(0.99)], [[], []])[0].categories.sort()).toEqual(['du_lich', 'tai_chinh']);
  });

  it('counts an article tagged with several sectors as a split vote', () => {
    const two = [art('A', 'https://vietnamplus.vn/1', ['giai_tri', 'tai_chinh']), art('B', 'https://nhandan.vn/2', ['du_lich'])];
    expect(clusterStories(two, [base, at(0.99)], [[], []])[0].categories).toEqual(['du_lich']);
  });

  it('keeps unrelated stories apart and sorts by papers', () => {
    const arts = [
      art('A1', 'https://vnexpress.net/1'),
      art('A2', 'https://tuoitre.vn/2'),
      art('B1', 'https://vnexpress.net/3'),
      art('B2', 'https://tuoitre.vn/4'),
      art('B3', 'https://thanhnien.vn/5'),
    ];
    const vecs = [at(1, 4, 0, 1), at(0.97, 4, 0, 1), at(1, 4, 2, 3), at(0.97, 4, 2, 3), at(0.96, 4, 2, 3)];
    const stories = clusterStories(arts, vecs, [[], [], [], [], []]);
    expect(stories.map((s) => s.papers)).toEqual([3, 2]);
  });
});
