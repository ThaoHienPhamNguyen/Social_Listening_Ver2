import { STOP_WORDS } from '../keyword-extractor.js';
import { CLAUSE_BREAK, cleanToken, hasNameSignal, isCapitalized } from './segmenter.js';

// Proper names in a text ("Tăng Duy Tân", "Ngày của Phở", "Vietlott"), read
// from capitalization. Used (user decision 2026-12-14) to link texts about the
// same event that share no selected keyword, and to give an event label its
// subject ("tăng duy tân: 2 năm yêu kín tiếng").

// Lowercase words allowed inside a name between two capitalized words.
const NAME_BRIDGE = new Set(['của']);
// Words that open a headline without being part of the name after them.
const SENTENCE_OPENERS = new Set([
  ...STOP_WORDS,
  'đến', 'tại', 'khi', 'sau', 'trước', 'với', 'từ', 'về', 'ở', 'giữa', 'trong', 'ngoài',
]);
// A name shared by more texts than this can't link texts: it is a place or
// country mentioned everywhere ("Việt Nam"), not an event.
const ANCHOR_MAX_SHARE_RATIO = 0.03;
const ANCHOR_MIN_MAX_DF = 8;
// A 2-syllable name is usually a province or a short brand ("Lạng Sơn",
// "Gia Lai") that many unrelated stories mention; on 2026-11-12 it linked an
// art show with a tourism plan. Only longer names identify one event.
const ANCHOR_MIN_SYLLABLES = 3;

export function nameRuns(text: string): string[] {
  const out: string[] = [];
  const add = (words: string[]) => {
    const name = words.join(' ').normalize('NFC').toLowerCase();
    if (!out.includes(name)) out.push(name);
  };
  // A dash between names ("Bích Phương - Tăng Duy Tân") separates them too.
  for (const clause of text.split(CLAUSE_BREAK)) {
    for (const part of clause.split(/\s[-–—]\s/)) {
      const tokens = part.split(/\s+/).map(cleanToken).filter(Boolean);
      if (tokens.length === 0 || !hasNameSignal(tokens)) continue;
      let i = 0;
      while (i < tokens.length) {
        if (!isCapitalized(tokens[i])) {
          i++;
          continue;
        }
        const start = i;
        let end = i + 1;
        while (end < tokens.length) {
          if (isCapitalized(tokens[end])) end++;
          else if (NAME_BRIDGE.has(tokens[end]) && end + 1 < tokens.length && isCapitalized(tokens[end + 1])) end += 2;
          else break;
        }
        const run = tokens.slice(start, end);
        if (start > 0) add(run);
        // At the start of a clause the first capital is positional. A leading
        // function word is dropped ("Đến Ngày của Phở" -> "ngày của phở");
        // otherwise the run counts only as a multi-word name ("Bích Phương").
        else if (SENTENCE_OPENERS.has(run[0].toLowerCase())) {
          if (run.length >= 2) add(run.slice(1));
        } else if (run.length >= 2) {
          add(run);
        }
        i = end;
      }
    }
  }
  return out;
}

export function buildAnchors(texts: string[]): string[][] {
  const runs = texts.map(nameRuns);
  const df = new Map<string, number>();
  for (const r of runs) for (const n of r) df.set(n, (df.get(n) ?? 0) + 1);
  const maxDf = Math.max(ANCHOR_MIN_MAX_DF, Math.ceil(texts.length * ANCHOR_MAX_SHARE_RATIO));
  return runs.map((r) => r.filter((n) => {
    const count = df.get(n) ?? 0;
    return count >= 2 && count <= maxDf && n.split(' ').length >= ANCHOR_MIN_SYLLABLES;
  }));
}
