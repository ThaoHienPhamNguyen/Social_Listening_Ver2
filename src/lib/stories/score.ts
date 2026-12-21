import { cosine } from '../keyword-quality/embedder.js';
import type { Story, StoryArticle } from './cluster.js';
import { STORY_CONTINUE } from './config.js';
import { publisherOf } from './publisher.js';

/** One prior 24 h window of articles, with a vector per article. */
export interface ArticleWindow {
  articles: StoryArticle[];
  vectors: Float32Array[];
}

/**
 * Average number of newspapers per prior window that covered the story:
 * articles within STORY_CONTINUE of the centroid, counted by distinct
 * newspaper. Windows without any count as 0.
 */
export function baselinePapers(centroid: Float32Array, windows: ArticleWindow[]): number {
  if (windows.length === 0) return 0;
  let total = 0;
  for (const w of windows) {
    const papers = new Set<string>();
    w.vectors.forEach((v, i) => {
      if (cosine(v, centroid) >= STORY_CONTINUE) papers.add(publisherOf(w.articles[i].url));
    });
    total += papers.size;
  }
  return total / windows.length;
}

/** Rise in newspapers over the baseline, relative once the baseline exceeds 1. */
export function storyGrowth(papersToday: number, baseline: number): number {
  return (papersToday - baseline) / Math.max(baseline, 1);
}

/**
 * One unique name per story (same order). A story reuses the stored name
 * closest to its centroid (cosine >= STORY_CONTINUE) so a story keeps its
 * name across runs and days; each stored name goes to one story only, best
 * matches first. Others keep their label. A name already taken falls back to
 * the story's next member title (memberTitles: closest to centroid first),
 * because two rows with the same name would collide in one upsert.
 */
export function assignNames(
  stories: Story[],
  storedNames: { name: string; vector: Float32Array }[],
  memberTitles: string[][]
): string[] {
  const pairs: { s: number; n: number; c: number }[] = [];
  stories.forEach((story, s) =>
    storedNames.forEach((stored, n) => {
      const c = cosine(story.centroid, stored.vector);
      if (c >= STORY_CONTINUE) pairs.push({ s, n, c });
    })
  );
  pairs.sort((a, b) => b.c - a.c);

  const names: (string | null)[] = stories.map(() => null);
  const usedStored = new Set<number>();
  for (const { s, n } of pairs) {
    if (names[s] !== null || usedStored.has(n)) continue;
    names[s] = storedNames[n].name;
    usedStored.add(n);
  }

  const taken = new Set(names.filter((n): n is string => n !== null));
  return stories.map((story, s) => {
    const reused = names[s];
    if (reused !== null) return reused;
    const candidates = [story.label, ...memberTitles[s]];
    const name = candidates.find((t) => !taken.has(t)) ?? `${story.label} (${s + 1})`;
    taken.add(name);
    return name;
  });
}
