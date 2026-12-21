import { cosine } from '../keyword-quality/embedder.js';
import { decodeHtmlEntities } from '../decode-html-entities.js';
import { MIN_PAPERS, STORY_ANCHORED, STORY_STRONG } from './config.js';
import { publisherOf } from './publisher.js';

export interface StoryArticle {
  title: string;
  url: string;
  categories: string[];
  snippet: string;
}

export interface Story {
  /** Indices into the article list given to clusterStories. */
  members: number[];
  /** Distinct newspapers among the members. */
  papers: number;
  /** Normalized mean of the members' vectors. */
  centroid: Float32Array;
  /** Member title closest to the centroid. */
  label: string;
  /** Majority category of the members (all tied ones kept). */
  categories: string[];
}

/** Trimmed, entity-decoded titles; a repeat of the same title by the same newspaper is dropped. */
export function dedupeArticles(articles: StoryArticle[]): StoryArticle[] {
  const seen = new Set<string>();
  const out: StoryArticle[] = [];
  for (const a of articles) {
    const title = decodeHtmlEntities(a.title).trim();
    const key = `${publisherOf(a.url)}\u0000${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...a, title });
  }
  return out;
}

export function centroidOf(vectors: Float32Array[]): Float32Array {
  const dim = vectors[0].length;
  const c = new Float32Array(dim);
  for (const v of vectors) for (let d = 0; d < dim; d++) c[d] += v[d];
  const norm = Math.sqrt(c.reduce((s, x) => s + x * x, 0)) || 1;
  for (let d = 0; d < dim; d++) c[d] /= norm;
  return c;
}

/**
 * Most-voted categories (ties kept). An article tagged with several sectors
 * splits its one vote between them, so a single-sector article outweighs it.
 */
export function majority(lists: string[][]): string[] {
  const counts = new Map<string, number>();
  for (const list of lists) {
    const set = new Set(list);
    for (const c of set) counts.set(c, (counts.get(c) ?? 0) + 1 / set.size);
  }
  const top = Math.max(0, ...counts.values());
  return top === 0 ? [] : [...counts].filter(([, n]) => top - n < 1e-9).map(([c]) => c);
}

/**
 * Groups articles reporting the same thing. Two titles are linked at cosine
 * >= STORY_STRONG, or >= STORY_ANCHORED when they share a proper name;
 * linked titles form one story. Stories need MIN_PAPERS distinct newspapers.
 */
export function clusterStories(articles: StoryArticle[], vectors: Float32Array[], anchors: string[][]): Story[] {
  const parent = articles.map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const anchorSets = anchors.map((a) => new Set(a));

  for (let i = 0; i < articles.length; i++) {
    for (let j = i + 1; j < articles.length; j++) {
      const c = cosine(vectors[i], vectors[j]);
      if (c < STORY_ANCHORED) continue;
      const linked = c >= STORY_STRONG || [...anchorSets[i]].some((a) => anchorSets[j]?.has(a));
      if (linked) parent[find(i)] = find(j);
    }
  }

  const groups = new Map<number, number[]>();
  articles.forEach((_, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), i]);
  });

  const stories: Story[] = [];
  for (const members of groups.values()) {
    const papers = new Set(members.map((i) => publisherOf(articles[i].url))).size;
    if (papers < MIN_PAPERS) continue;
    const centroid = centroidOf(members.map((i) => vectors[i]));
    const closest = [...members].sort((a, b) => cosine(vectors[b], centroid) - cosine(vectors[a], centroid))[0];
    stories.push({
      members,
      papers,
      centroid,
      label: articles[closest].title,
      categories: majority(members.map((i) => articles[i].categories)),
    });
  }
  return stories.sort((a, b) => b.papers - a.papers || b.members.length - a.members.length);
}
