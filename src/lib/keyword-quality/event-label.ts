import { STOP_WORDS } from '../keyword-extractor.js';
import type { Lexicon } from './lexicon.js';
import { segment } from './segmenter.js';
import { nameRuns } from './name-anchors.js';
import { isTopicPhrase } from './candidates.js';

// Event group labels built from the member texts themselves (user decision
// 2026-12-14): a label should say what happened AND the detail ("trúng
// vietlott 52 tỷ đồng"), which no single selected keyword does.
//
// The label is a run of consecutive words shared by at least half of the
// member texts (minimum 2), capped at MAX_LABEL_SYLLABLES. Length wins up to
// GOOD_LABEL_SYLLABLES, because the phrase most texts share tends to be just
// the detail ("52 tỷ đồng") while a longer one carries the action. Past that,
// more sharing texts wins, then the phrase starting earliest in the titles —
// a headline's first clause is its topic ("Lãi suất BIDV mới nhất ngày 13/12:
// Gửi tiết kiệm..."), then the longer phrase at that start.
const MAX_LABEL_SYLLABLES = 8;
const GOOD_LABEL_SYLLABLES = 5;
const MIN_LABEL_SYLLABLES = 2;
// Filler words dropped from inside a label before a number ("trúng vietlott
// hơn 52 tỷ đồng"); elsewhere they are content (triển lãm "Một bát thương").
const INTERIOR_FILLER = new Set(['hơn', 'một', 'khoảng']);
// A trailing date makes the label change every day ("... ngày 13/12"):
// dd/mm, dd/mm/yyyy, dd.mm.yyyy, mm/yyyy.
const DATE_TOKEN = /^(?:\d{1,2}\/\d{1,2}(?:\/\d{4})?|\d{1,2}\.\d{1,2}\.\d{4}|\d{1,2}\/\d{4})$/;
// Date words left dangling at the end once the date is gone ("mới nhất ngày").
// Kept after a number ("kỷ niệm 10 năm").
const DATE_WORDS = new Set(['ngày', 'tháng', 'năm']);
// Words a label must not start or end with.
const EDGE_WORDS = new Set([
  ...STOP_WORDS,
  'hơn', 'một', 'khoảng', 'khi', 'đến', 'tại', 'ở', 'còn', 'được',
  'cùng', 'lên', 'xuống', 'tới', 'gây',
]);

function syllables(words: string[]): number {
  return words.reduce((n, w) => n + w.split(' ').length, 0);
}

const isNumber = (w: string | undefined): boolean => w !== undefined && /^\d/.test(w);

function tidy(words: string[]): string[] {
  let start = 0;
  let end = words.length;
  while (start < end && EDGE_WORDS.has(words[start])) start++;
  for (;;) {
    const last = words[end - 1];
    if (end <= start) break;
    if (EDGE_WORDS.has(last) || DATE_TOKEN.test(last)) end--;
    else if (DATE_WORDS.has(last) && !(end - 2 >= start && isNumber(words[end - 2]))) end--;
    else break;
  }
  const core = words.slice(start, end);
  return core.filter(
    (w, i) => i === 0 || i === core.length - 1 || !INTERIOR_FILLER.has(w) || !isNumber(core[i + 1])
  );
}

export function eventLabelFromTexts(texts: string[], lexicon: Lexicon): string | null {
  const minShare = Math.max(2, Math.ceil(texts.length / 2));
  // phrase -> its words, member indices containing it, and its earliest
  // (clause, word) position across all members
  type Start = [clause: number, word: number];
  const earlier = (a: Start, b: Start): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const spans = new Map<string, { words: string[]; members: Set<number>; start: Start }>();
  texts.forEach((text, idx) => {
    segment(text, lexicon).forEach((clause, c) => {
      const words = clause.map((t) => t.text);
      for (let i = 0; i < words.length; i++) {
        for (let j = i + 1; j <= words.length; j++) {
          const span = words.slice(i, j);
          if (syllables(span) > MAX_LABEL_SYLLABLES) break;
          const key = span.join(' ');
          const here: Start = [c, i];
          const entry = spans.get(key);
          if (entry) {
            entry.members.add(idx);
            if (earlier(here, entry.start)) entry.start = here;
          } else {
            spans.set(key, { words: span, members: new Set([idx]), start: here });
          }
        }
      }
    });
  });

  type Pick = { label: string; syl: number; share: number; start: Start };
  const better = (a: Pick, b: Pick): boolean => {
    const ga = Math.min(a.syl, GOOD_LABEL_SYLLABLES);
    const gb = Math.min(b.syl, GOOD_LABEL_SYLLABLES);
    if (ga !== gb) return ga > gb;
    if (a.share !== b.share) return a.share > b.share;
    if (earlier(a.start, b.start)) return true;
    if (earlier(b.start, a.start)) return false;
    return a.syl > b.syl;
  };

  let best: Pick | null = null;
  for (const { words, members, start } of spans.values()) {
    if (members.size < minShare) continue;
    const tidied = tidy(words);
    const syl = syllables(tidied);
    if (syl < MIN_LABEL_SYLLABLES) continue;
    if (!isTopicPhrase(tidied.join(' '), lexicon)) continue;
    const pick = { label: tidied.join(' '), syl, share: members.size, start };
    if (!best || better(pick, best)) best = pick;
  }
  if (!best) return null;
  return withSubject(extendWithSharedWords(best.label, texts, lexicon, minShare), texts);
}

// Time words say when, not what; extending with them gives the daily
// "giá vàng hôm nay" instead of the trend.
const TIME_WORDS = new Set(['hôm nay', 'hôm qua', 'mới nhất', 'sáng', 'trưa', 'chiều', 'tối', 'đêm', 'nay']);

// The contiguous label can be just the subject when members word the rest
// differently: 8 gold articles share only "giá vàng", yet 5 go on to say
// "giảm" a few words later ("giá vàng thế giới giảm", "giá vàng trong nước,
// quốc tế cùng giảm" — 2026-12-14). Append, in order, a word that at least
// minShare members use after the label in the same clause, as long as it is
// not simply the next word everywhere (that phrase was already on offer).
function extendWithSharedWords(label: string, texts: string[], lexicon: Lexicon, minShare: number): string {
  const labelSyllables = label.split(' ');
  // Per member: the first clause holding the label, as segmented words, and
  // the word index just past the label.
  let places: { words: string[]; end: number }[] = [];
  for (const text of texts) {
    for (const clause of segment(text, lexicon)) {
      const words = clause.map((t) => t.text);
      const end = wordIndexAfter(words, labelSyllables);
      if (end >= 0) {
        places.push({ words, end });
        break;
      }
    }
  }
  const result = [label];
  let syl = labelSyllables.length;
  for (;;) {
    const support = new Map<string, { n: number; gapped: boolean }>();
    for (const { words, end } of places) {
      const seen = new Set<string>();
      for (let i = end; i < words.length; i++) {
        const w = words[i];
        if (seen.has(w)) continue;
        seen.add(w);
        const s = support.get(w) ?? { n: 0, gapped: false };
        s.n += 1;
        s.gapped ||= i > end;
        support.set(w, s);
      }
    }
    let pick: string | null = null;
    let pickN = 0;
    for (const [w, { n, gapped }] of support) {
      if (n < minShare || !gapped || n <= pickN || result.includes(w)) continue;
      if (EDGE_WORDS.has(w) || DATE_WORDS.has(w) || TIME_WORDS.has(w) || DATE_TOKEN.test(w) || isNumber(w)) continue;
      if (!isTopicPhrase([...result, w].join(' '), lexicon)) continue;
      pick = w;
      pickN = n;
    }
    if (!pick || syl + pick.split(' ').length > MAX_LABEL_SYLLABLES) break;
    result.push(pick);
    syl += pick.split(' ').length;
    places = places
      .map(({ words, end }) => ({ words, end: words.indexOf(pick!, end) + 1 }))
      .filter((p) => p.end > 0);
  }
  return result.join(' ');
}

// Index of the word just past a contiguous occurrence of the label's
// syllables that ends on a word boundary, or -1.
function wordIndexAfter(words: string[], labelSyllables: string[]): number {
  const syllables = words.map((w) => w.split(' '));
  for (let start = 0; start < words.length; start++) {
    let k = 0;
    let i = start;
    while (i < words.length && k < labelSyllables.length) {
      const ws = syllables[i];
      if (!ws.every((x, j) => labelSyllables[k + j] === x)) break;
      k += ws.length;
      i++;
    }
    if (k === labelSyllables.length) return i;
  }
  return -1;
}

// A label must say WHO or WHAT (user decision 2026-12-14): "2 năm yêu kín
// tiếng" alone doesn't. When the label contains none of the names the member
// texts share, prefix the most shared ones.
const MAX_SUBJECT_NAMES = 2;
// 1-syllable runs are quoted words or units ("Một", "USD", "AI"); very long
// runs are lists of brands. Neither reads as a subject.
const SUBJECT_MIN_SYLLABLES = 2;
const SUBJECT_MAX_SYLLABLES = 4;

export function withSubject(label: string, texts: string[]): string {
  const counts = new Map<string, number>(); // Map order = first appearance
  for (const text of texts) {
    for (const name of nameRuns(text)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const shared = [...counts].filter(([name, n]) => {
    const syl = name.split(' ').length;
    return n >= 2 && syl >= SUBJECT_MIN_SYLLABLES && syl <= SUBJECT_MAX_SYLLABLES;
  });
  // Whole words only: "lê na" is not in "lê nam bộ".
  const padded = ` ${label} `;
  if (shared.length === 0 || shared.some(([name]) => padded.includes(` ${name} `))) return label;
  const names = shared
    .sort((a, b) => b[1] - a[1]) // stable: ties keep first appearance
    .slice(0, MAX_SUBJECT_NAMES)
    .map(([name]) => name);
  return `${names.join(', ')}: ${label}`;
}
