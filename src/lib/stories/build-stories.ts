import { cosine, type Embedder } from '../keyword-quality/embedder.js';
import type { Lexicon } from '../keyword-quality/lexicon.js';
import { buildAnchors } from '../keyword-quality/name-anchors.js';
import { absorbIntoTopics, findTopics } from './topics.js';
import { clusterStories, dedupeArticles, type StoryArticle } from './cluster.js';
import { assignNames, baselinePapers, storyGrowth, type ArticleWindow } from './score.js';

export interface ScoredStory {
  name: string;
  members: StoryArticle[];
  papers: number;
  baseline: number;
  growth: number;
  categories: string[];
  /** Set when the row is a big topic: the shared name, lower case. */
  topic?: string;
}

/**
 * Today's stories, scored against the prior windows (newest first, one per
 * 24 h). storedNames are earlier story names; only those that are exact
 * titles of an article in today or the prior windows are reused, which keeps
 * old fragment keywords ("máy bay đặc biệt vượt") from ever naming a story.
 */
export async function buildStories(input: {
  today: StoryArticle[];
  priorWindows: StoryArticle[][];
  storedNames: string[];
  embedder: Embedder;
  /** When given, big topics replace the stories they cover. */
  lexicon?: Lexicon;
}): Promise<ScoredStory[]> {
  const today = dedupeArticles(input.today);
  if (today.length === 0) return [];
  const prior = input.priorWindows.map(dedupeArticles);

  const titles = [...new Set([...today, ...prior.flat()].map((a) => a.title))];
  const embedded = await input.embedder.embed(titles);
  const vectorOf = new Map(titles.map((t, i) => [t, embedded[i]]));
  const vectors = (articles: StoryArticle[]) => articles.map((a) => vectorOf.get(a.title)!);

  const todayVectors = vectors(today);
  const stories = clusterStories(today, todayVectors, buildAnchors(today.map((a) => a.title)));
  const windows: ArticleWindow[] = prior.map((articles) => ({ articles, vectors: vectors(articles) }));

  const memberTitles = stories.map((s) =>
    [...s.members]
      .sort((a, b) => cosine(todayVectors[b], s.centroid) - cosine(todayVectors[a], s.centroid))
      .map((i) => today[i].title)
  );
  const stored = [...new Set(input.storedNames)]
    .filter((name) => vectorOf.has(name))
    .map((name) => ({ name, vector: vectorOf.get(name)! }));
  const names = assignNames(stories, stored, memberTitles);

  const scored = stories
    .map((s, i) => {
      const baseline = baselinePapers(s.centroid, windows);
      return {
        name: names[i],
        members: s.members.map((m) => today[m]),
        papers: s.papers,
        baseline,
        growth: storyGrowth(s.papers, baseline),
        categories: s.categories,
      };
    })
    .sort((a, b) => b.growth - a.growth || b.members.length - a.members.length);

  // Big topics replace the stories they cover (src/lib/stories/topics.ts).
  if (!input.lexicon) return scored;
  const topics = findTopics(today, todayVectors, prior, input.lexicon);
  return absorbIntoTopics(scored, topics, today, todayVectors, input.lexicon);
}
