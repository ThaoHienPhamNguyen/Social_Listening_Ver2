// Big topics: one proper name (a person, film, company) covered from many
// angles by several newspapers. A topic replaces the stories it covers, so
// "Avengers: Doomsday" is one row instead of five small stories.
// Design: docs/superpowers/specs/2026-12-21-rss-big-topics-design.md.
import { cosine } from '../keyword-quality/embedder.js';
import type { Lexicon } from '../keyword-quality/lexicon.js';
import { nameRuns } from '../keyword-quality/name-anchors.js';
import { centroidOf, type StoryArticle } from './cluster.js';
import type { ScoredStory } from './build-stories.js';
import { TOPIC_COHERENCE, TOPIC_LIST_NAMES, TOPIC_MAX_REUSED_SHARE, TOPIC_MIN_PAPERS } from './config.js';
import { publisherOf } from './publisher.js';
import { storyGrowth } from './score.js';
import { TOPIC_STOPLIST } from './topic-stoplist.js';

export interface Topic {
  /** Lower-case name, e.g. "avengers", "hậu hoàng". */
  name: string;
  /** Indices into today's articles that mention the name. */
  members: number[];
  papers: number;
  baseline: number;
  growth: number;
}

// A capitalized Latin word of 4+ letters with no letter on either side.
const FOREIGN_WORD = /(?<!\p{L})[A-Z][A-Za-z]{3,}(?!\p{L})/gu;

/**
 * Names a title is about: multi-syllable proper names ("hậu hoàng",
 * "robert downey jr") and capitalized foreign words that are not Vietnamese
 * syllables ("avengers", "vietjet"). Places, countries and generic words in
 * TOPIC_STOPLIST are dropped: they join unrelated news.
 */
export function topicNames(title: string, lexicon: Lexicon): string[] {
  const names = nameRuns(title).filter((n) => n.split(' ').length >= 2);
  const foreign = [...title.normalize('NFC').matchAll(FOREIGN_WORD)]
    .map((m) => m[0].toLowerCase())
    .filter((w) => !lexicon.has(w));
  const all = [...new Set([...names, ...foreign])];
  // "Gửi tiền tại BIDV, VietinBank, Agribank, HDBank…" lists names; it is about none of them.
  // Only brand-like words count, and not words of a longer name ("robert" in
  // "robert downey jr"): a line-up of singers ("Ngọc Sơn, Hương Lan, Tóc Tiên")
  // is still news about them.
  const brands = foreign.filter((w) => !names.some((m) => m.split(' ').includes(w)));
  if (new Set(brands).size >= TOPIC_LIST_NAMES) return [];
  return all.filter((n) => !TOPIC_STOPLIST.has(n));
}

function papersOf(articles: StoryArticle[]): number {
  return new Set(articles.map((a) => publisherOf(a.url))).size;
}

/**
 * Names mentioned by TOPIC_MIN_PAPERS newspapers today whose titles are about
 * one thing (mean cosine to their centroid >= TOPIC_COHERENCE), scored like
 * stories against the papers that mentioned the name on prior days.
 */
export function findTopics(
  today: StoryArticle[],
  vectors: Float32Array[],
  priorWindows: StoryArticle[][],
  lexicon: Lexicon
): Topic[] {
  const byName = new Map<string, number[]>();
  today.forEach((a, i) => {
    for (const n of topicNames(a.title, lexicon)) {
      const list = byName.get(n) ?? [];
      list.push(i);
      byName.set(n, list);
    }
  });
  const priorNames = priorWindows.map((w) => w.map((a) => new Set(topicNames(a.title, lexicon))));

  const topics: Topic[] = [];
  for (const [name, members] of byName) {
    const papers = papersOf(members.map((i) => today[i]));
    if (papers < TOPIC_MIN_PAPERS) continue;
    const memberVectors = members.map((i) => vectors[i]);
    const centroid = centroidOf(memberVectors);
    const coherence = memberVectors.reduce((s, v) => s + cosine(v, centroid), 0) / memberVectors.length;
    if (coherence < TOPIC_COHERENCE) continue;
    const baseline =
      priorWindows.length === 0
        ? 0
        : priorWindows.reduce(
            (s, w, k) => s + papersOf(w.filter((_, j) => priorNames[k][j].has(name))),
            0
          ) / priorWindows.length;
    topics.push({ name, members, papers, baseline, growth: storyGrowth(papers, baseline) });
  }
  return topics.sort((a, b) => b.growth - a.growth || b.members.length - a.members.length);
}

function majority(lists: string[][]): string[] {
  const counts = new Map<string, number>();
  for (const list of lists) for (const c of new Set(list)) counts.set(c, (counts.get(c) ?? 0) + 1);
  const top = Math.max(0, ...counts.values());
  return top === 0 ? [] : [...counts].filter(([, n]) => n === top).map(([c]) => c);
}

/**
 * Replaces the stories each topic covers (at least half their articles
 * mention the name) with one row for the topic, named by its most central
 * headline. Best topics first; a topic whose articles mostly went to an
 * earlier topic, or that adds no article to the one story it covers, is
 * skipped. The row keeps the growth of its hottest story. Output is sorted
 * like buildStories.
 */
export function absorbIntoTopics(
  stories: ScoredStory[],
  topics: Topic[],
  today: StoryArticle[],
  vectors: Float32Array[]
): ScoredStory[] {
  const indexOf = new Map(today.map((a, i) => [a.url, i]));
  let remaining = [...stories];
  const used = new Set<number>();
  const rows: ScoredStory[] = [];

  for (const t of topics) {
    const reused = t.members.filter((i) => used.has(i)).length / t.members.length;
    if (reused >= TOPIC_MAX_REUSED_SHARE) continue;
    const inTopic = new Set(t.members);
    const covered = remaining.filter(
      (s) => s.members.filter((m) => inTopic.has(indexOf.get(m.url) ?? -1)).length * 2 >= s.members.length
    );
    if (t.members.length <= Math.max(0, ...covered.map((s) => s.members.length))) continue;

    remaining = remaining.filter((s) => !covered.includes(s));
    const taken = new Set([...remaining, ...rows].map((s) => s.name));
    const centroid = centroidOf(t.members.map((i) => vectors[i]));
    const byCentrality = [...t.members].sort((a, b) => cosine(vectors[b], centroid) - cosine(vectors[a], centroid));
    const head = byCentrality.find((i) => !taken.has(today[i].title));
    if (head === undefined) {
      remaining.push(...covered);
      continue;
    }
    t.members.forEach((i) => used.add(i));
    const members = byCentrality.map((i) => today[i]);
    rows.push({
      name: today[head].title,
      members,
      papers: t.papers,
      baseline: t.baseline,
      // A topic is at least as hot as its hottest story ("Avengers thu 100 tỷ").
      growth: Math.max(t.growth, ...covered.map((c) => c.growth)),
      categories: majority(members.map((m) => m.categories)),
      topic: t.name,
    });
  }

  return [...rows, ...remaining].sort((a, b) => b.growth - a.growth || b.members.length - a.members.length);
}
