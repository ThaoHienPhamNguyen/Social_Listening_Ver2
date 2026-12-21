import { describe, it, expect } from 'vitest';
import { StoryTopicSource } from '../../src/lib/stories/story-topic-source.js';
import { FakeArticleRepository } from '../fakes/fake-article-repository.js';
import { FakeCandidateTopicRepository } from '../fakes/fake-candidate-topic-repository.js';
import { FakeTopicArticleDataRepository } from '../fakes/fake-topic-article-data-repository.js';
import { FakeEmbedder } from '../fakes/fake-embedder.js';
import type { Article, CandidateTopic } from '../../src/types.js';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function article(title: string, url: string, createdHoursAgo: number, categories = ['tai_chinh']): Article {
  return { title, url, categories, snippet: `snip ${title}`, created_at: hoursAgo(createdHoursAgo) } as Article;
}

// cos(at(x), at(1)) = x on axes 0/1; axis 2 is unrelated.
const at = (c: number) => [c, Math.sqrt(1 - c * c), 0];
const VECTORS: Record<string, number[]> = {
  'Pomina nộp đơn phá sản': at(1),
  'Pomina bị chủ nợ nộp đơn': at(0.99),
  'Chủ nợ đòi Pomina phá sản': at(0.98),
  'Hôm qua Pomina bị kiện': at(0.97),
  'Tin lẻ một báo': [0, 0, 1],
};

function setup() {
  const articles = new FakeArticleRepository();
  articles.articles = [
    article('Pomina nộp đơn phá sản', 'https://vnexpress.net/1', 2),
    article('Pomina bị chủ nợ nộp đơn', 'https://tuoitre.vn/2', 3),
    article('Chủ nợ đòi Pomina phá sản', 'https://thanhnien.vn/3', 5),
    article('Tin lẻ một báo', 'https://vnexpress.net/4', 4),
    // prior window 1 (24–48 h ago)
    article('Hôm qua Pomina bị kiện', 'https://vnexpress.net/5', 30),
  ];
  const history = new FakeCandidateTopicRepository();
  const links = new FakeTopicArticleDataRepository();
  const embedder = new FakeEmbedder(VECTORS);
  const source = new StoryTopicSource(articles, embedder, history, links, () => NOW);
  return { articles, history, links, embedder, source };
}

const stored = (keyword: string, date: string): CandidateTopic =>
  ({ source: 'rss', keyword, date, metric_value: 3, growth_rate: 1, category_hint: [], is_shortlisted: false }) as CandidateTopic;

describe('StoryTopicSource', () => {
  it('returns one candidate per multi-paper story with precomputed growth', async () => {
    const { source } = setup();
    const out = await source.fetchCandidates();
    expect(out).toHaveLength(1);
    expect(out[0].metric_value).toBe(3);
    expect(out[0].growth_rate).toBeCloseTo(3 - 1 / 7);
    expect(out[0].knownCategories).toEqual(['tai_chinh']);
    expect(out[0].categoriesFinal).toBe(true);
  });

  it('reuses a stored name that is an article title', async () => {
    const { source, history } = setup();
    history.candidates.push(stored('Hôm qua Pomina bị kiện', '2026-12-19'));
    const out = await source.fetchCandidates();
    expect(out[0].keyword).toBe('Hôm qua Pomina bị kiện');
  });

  it('ignores a stored fragment keyword', async () => {
    const { source, history } = setup();
    // not an article title: must never be embedded (FakeEmbedder throws on unknown text) nor used
    history.candidates.push(stored('máy bay đặc biệt vượt', '2026-12-19'));
    const out = await source.fetchCandidates();
    expect(out[0].keyword).not.toBe('máy bay đặc biệt vượt');
  });

  it('writes topic_article_data links for every member', async () => {
    const { source, links } = setup();
    const [c] = await source.fetchCandidates();
    expect(links.links.map((l) => l.article_url).sort()).toEqual([
      'https://thanhnien.vn/3',
      'https://tuoitre.vn/2',
      'https://vnexpress.net/1',
    ]);
    expect(new Set(links.links.map((l) => l.keyword))).toEqual(new Set([c.keyword]));
    expect(links.links.every((l) => l.date === '2026-12-20' && l.source === 'rss')).toBe(true);
    // rank-and-select reads the latest write from fetched_at
    expect(links.links.every((l) => l.fetched_at === NOW.toISOString())).toBe(true);
  });

  it('returns [] and does not embed when there are no articles today', async () => {
    const { source, articles, embedder } = setup();
    articles.articles = articles.articles.filter((a) => a.title === 'Hôm qua Pomina bị kiện');
    expect(await source.fetchCandidates()).toEqual([]);
    expect(embedder.calls).toHaveLength(0);
  });

  it('propagates embedder failure', async () => {
    const { articles, history, links } = setup();
    const failing = { embed: async () => Promise.reject(new Error('model download failed')) };
    const source = new StoryTopicSource(articles, failing, history, links, () => NOW);
    await expect(source.fetchCandidates()).rejects.toThrow('model download failed');
  });
});
