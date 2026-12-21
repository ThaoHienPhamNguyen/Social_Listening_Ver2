// Big topics: one proper name (a person, film, company) covered from many
// angles by several newspapers. A topic replaces the stories it covers, so
// "Avengers: Doomsday" is one row instead of five small stories.
// Design: docs/superpowers/specs/2026-12-21-rss-big-topics-design.md.
import { cosine } from '../keyword-quality/embedder.js';
import type { Lexicon } from '../keyword-quality/lexicon.js';
import { nameRuns } from '../keyword-quality/name-anchors.js';
import { centroidOf, majority, type StoryArticle } from './cluster.js';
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

/** The name as the titles write it (most common spelling); else each word capitalized. */
export function displayName(name: string, titles: string[]): string {
  const words = name.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(?<!\\p{L})${words.join('\\s+')}(?!\\p{L})`, 'giu');
  const counts = new Map<string, number>();
  for (const t of titles) {
    for (const m of t.normalize('NFC').matchAll(re)) {
      const form = m[0].replace(/\s+/g, ' ');
      counts.set(form, (counts.get(form) ?? 0) + 1);
    }
  }
  if (counts.size > 0) {
    const [form] = [...counts].sort((a, b) => b[1] - a[1])[0];
    const total = [...counts.values()].reduce((s, c) => s + c, 0);
    // A one-word brand reads better with the capitalized word that usually
    // follows it: "Harry" -> "Harry Potter", "Avengers" -> "Avengers: Doomsday".
    if (!name.includes(' ')) {
      // Case-sensitive (\p{Lu} must stay upper case), so match the spelling found above.
      const esc = form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // "Doomsday" -> "Avengers: Doomsday": a capitalized Latin word usually
      // before it. Latin-only, so Vietnamese sentence starts ("Hãng") never join.
      const prev = new RegExp(`(?<!\\p{L})([A-Z][A-Za-z0-9]*)(:?\\s+)${esc}(?!\\p{L})`, 'gu');
      const before = new Map<string, number>();
      for (const t of titles) {
        for (const m of t.normalize('NFC').matchAll(prev)) {
          const f = `${m[1]}${m[2].startsWith(':') ? ': ' : ' '}${form}`;
          before.set(f, (before.get(f) ?? 0) + 1);
        }
      }
      const bestBefore = [...before].sort((a, b) => b[1] - a[1])[0];
      if (bestBefore && bestBefore[1] * 2 >= total) return bestBefore[0];
      const next = new RegExp(`(?<!\\p{L})${esc}(:?\\s+)(\\p{Lu}[\\p{L}\\p{N}]*)(?!\\p{L})`, 'gu');
      const longer = new Map<string, number>();
      for (const t of titles) {
        for (const m of t.normalize('NFC').matchAll(next)) {
          const f = `${m[0].slice(0, m[0].length - m[1].length - m[2].length)}${m[1].startsWith(':') ? ': ' : ' '}${m[2]}`;
          longer.set(f, (longer.get(f) ?? 0) + 1);
        }
      }
      const best = [...longer].sort((a, b) => b[1] - a[1])[0];
      if (best && best[1] * 2 >= total) return best[0];
    }
    return form;
  }
  return name.replace(/(^|\s)(\p{L})/gu, (_, sp: string, c: string) => sp + c.toUpperCase());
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

// Two or more capitalized Latin words in a row ("V Concert", "Asia Top Awards",
// "Avengers: Doomsday").
const LATIN_PHRASE = /(?<![\p{L}\p{N}])[A-Z][A-Za-z0-9]*(?::?\s+[A-Z][A-Za-z0-9]*)+(?![\p{L}\p{N}])/gu;

/**
 * An English event or brand name that at least a third of the titles (and
 * two or more) share, with
 * a word that is not a Vietnamese syllable ("Concert", "Awards"), so
 * unaccented Vietnamese names ("Thanh Long") never count.
 */
function eventName(titles: string[], lexicon: Lexicon): string | undefined {
  const counts = new Map<string, number>();
  for (const t of titles) {
    const found = new Set([...t.normalize("NFC").matchAll(LATIN_PHRASE)].map((m) => m[0].replace(/:?\s+/g, (sep) => (sep.startsWith(":") ? ": " : " "))));
    for (const p of found) {
      if (p.split(" ").some((w) => w.length >= 3 && !lexicon.has(w.toLowerCase()))) counts.set(p, (counts.get(p) ?? 0) + 1);
    }
  }
  const best = [...counts].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0];
  return best && best[1] >= 2 && best[1] * 3 >= titles.length ? best[0] : undefined;
}

/**
 * Replaces the stories each topic covers (at least half their articles
 * mention the name) with one row for the topic, named by the name as the
 * headlines write it. Best topics first; a topic whose articles mostly went to an
 * earlier topic, or that adds no article to the one story it covers, is
 * skipped. The row keeps the growth of its hottest story. Output is sorted
 * like buildStories.
 */
export function absorbIntoTopics(
  stories: ScoredStory[],
  topics: Topic[],
  today: StoryArticle[],
  vectors: Float32Array[],
  lexicon?: Lexicon
): ScoredStory[] {
  const indexOf = new Map(today.map((a, i) => [a.url, i]));
  let remaining = [...stories];
  const used = new Set<number>();
  const rows: ScoredStory[] = [];
  const rowMembers: number[][] = [];
  const owner = new Map<number, number>();
  const mentions = (name: string, idx: number[]) =>
    idx.filter((i) => today[i].title.normalize('NFC').toLowerCase().includes(name)).length;

  for (const t of topics) {
    // Two names of one event ("V Concert", "Hương Lan" singing at it): when
    // half this topic's articles already belong to one row, it joins that row.
    const shared = new Map<number, number>();
    for (const i of t.members) {
      const o = owner.get(i);
      if (o !== undefined) shared.set(o, (shared.get(o) ?? 0) + 1);
    }
    const [best, n] = [...shared].sort((a, b) => b[1] - a[1])[0] ?? [-1, 0];
    if (n * 2 >= t.members.length) {
      const inTopic = new Set(t.members);
      const covered = remaining.filter(
        (s) => s.members.filter((m) => inTopic.has(indexOf.get(m.url) ?? -1)).length * 2 >= s.members.length
      );
      remaining = remaining.filter((s) => !covered.includes(s));
      const added = t.members.filter((i) => !owner.has(i));
      const idx = [...rowMembers[best], ...added];
      added.forEach((i) => {
        owner.set(i, best);
        used.add(i);
      });
      rowMembers[best] = idx;
      const row = rows[best];
      const centroid = centroidOf(idx.map((i) => vectors[i]));
      const members = [...idx].sort((a, b) => cosine(vectors[b], centroid) - cosine(vectors[a], centroid)).map((i) => today[i]);
      // The row keeps the name more of its headlines mention (ties: the earlier one).
      let topic = mentions(t.name, idx) > mentions(row.topic!, idx) ? t.name : row.topic!;
      let name = displayName(topic, members.map((m) => m.title));
      // Two names joined by one event read better as the event: "V Concert",
      // not "Hương Lan"; "Asia Top Awards", not one of its winners.
      const event = lexicon ? eventName(members.map((m) => m.title), lexicon) : undefined;
      if (event) {
        name = event;
        topic = event.toLowerCase();
      }
      const clash = [...remaining, ...rows].some((s) => s !== row && s.name.toLowerCase() === name.toLowerCase());
      rows[best] = {
        ...row,
        name: clash ? row.name : name,
        topic: clash ? row.topic : topic,
        members,
        papers: papersOf(members),
        growth: Math.max(row.growth, t.growth, ...covered.map((c) => c.growth)),
        categories: majority(members.map((m) => m.categories)),
      };
      continue;
    }

    const reused = t.members.filter((i) => used.has(i)).length / t.members.length;
    if (reused >= TOPIC_MAX_REUSED_SHARE) continue;
    const inTopic = new Set(t.members);
    const covered = remaining.filter(
      (s) => s.members.filter((m) => inTopic.has(indexOf.get(m.url) ?? -1)).length * 2 >= s.members.length
    );
    if (t.members.length <= Math.max(0, ...covered.map((s) => s.members.length))) continue;

    remaining = remaining.filter((s) => !covered.includes(s));
    const taken = new Set([...remaining, ...rows].map((s) => s.name.toLowerCase()));
    const centroid = centroidOf(t.members.map((i) => vectors[i]));
    const byCentrality = [...t.members].sort((a, b) => cosine(vectors[b], centroid) - cosine(vectors[a], centroid));
    const members = byCentrality.map((i) => today[i]);
    // Named by the name itself ("Avengers", "Hậu Hoàng"): short, readable, and
    // the same row day after day. The topic page lists the full headlines.
    const name = displayName(t.name, members.map((m) => m.title));
    if (taken.has(name.toLowerCase())) {
      remaining.push(...covered);
      continue;
    }
    t.members.forEach((i) => {
      used.add(i);
      if (!owner.has(i)) owner.set(i, rows.length);
    });
    rowMembers.push([...t.members]);
    rows.push({
      name,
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
