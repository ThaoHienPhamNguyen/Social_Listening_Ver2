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
// Long names that are still mentioned in countless unrelated stories; leaders'
// names are left to the stricter anchor-only threshold in group-events.ts.
const ANCHOR_STOPLIST = new Set(['hồ chí minh', 'thành phố hồ chí minh', 'tp hồ chí minh', 'việt nam', 'hà nội']);

// Names separated by a dash, spaced ("Bích Phương - Tăng Duy Tân") or not
// ("Bích Phương-Tăng Duy Tân", a letter then a capital).
const NAME_DASH = /\s[-–—]\s|(?<=\p{L})[-–—](?=\p{Lu})/u;
// A raw token ending in a comma ends a name list item ("Hà Nội, Đà Nẵng").
const ENDS_WITH_COMMA = /,[^\p{L}\p{N}]*$/u;

interface NameRun {
  name: string;
  // The run began at its clause's first word, where a capital is positional
  // ("Người Hà Nội đổ xô…"), so on its own it is no evidence of a name.
  positional: boolean;
}

function scanNameRuns(input: string): NameRun[] {
  const text = input.normalize('NFC');
  const out: NameRun[] = [];
  const add = (words: string[], positional: boolean) => {
    out.push({ name: words.join(' ').toLowerCase(), positional });
  };
  for (const clause of text.split(CLAUSE_BREAK)) {
    let clauseStart = true;
    for (const part of clause.split(NAME_DASH)) {
      const raw: string[] = [];
      for (const t of part.split(/\s+/)) {
        if (cleanToken(t) !== '') raw.push(t);
        // A detached comma ("Hà Nội , Đà Nẵng") still ends the token before it.
        else if (t.includes(',') && raw.length > 0) raw[raw.length - 1] += ',';
      }
      const tokens = raw.map(cleanToken);
      if (tokens.length === 0) continue;
      const atClauseStart = clauseStart;
      clauseStart = false;
      if (!hasNameSignal(tokens)) continue;
      let i = 0;
      while (i < tokens.length) {
        if (!isCapitalized(tokens[i])) {
          i++;
          continue;
        }
        const start = i;
        let end = i + 1;
        while (end < tokens.length && !ENDS_WITH_COMMA.test(raw[end - 1])) {
          if (isCapitalized(tokens[end])) end++;
          else if (
            NAME_BRIDGE.has(tokens[end]) &&
            !ENDS_WITH_COMMA.test(raw[end]) &&
            end + 1 < tokens.length &&
            isCapitalized(tokens[end + 1])
          ) end += 2;
          else break;
        }
        const run = tokens.slice(start, end);
        const positional = atClauseStart && start === 0;
        if (start > 0) add(run, positional);
        // At the start of a part the first capital is positional. A leading
        // function word is dropped ("Đến Ngày của Phở" -> "ngày của phở");
        // otherwise the run counts only as a multi-word name ("Bích Phương").
        else if (SENTENCE_OPENERS.has(run[0].toLowerCase())) {
          if (run.length >= 2) add(run.slice(1), positional);
        } else if (run.length >= 2) {
          add(run, positional);
        }
        i = end;
      }
    }
  }
  return out;
}

export function nameRuns(text: string): string[] {
  return [...new Set(scanNameRuns(text).map((r) => r.name))];
}

export function buildAnchors(texts: string[]): string[][] {
  const scanned = texts.map(scanNameRuns);
  const runs = scanned.map((s) => [...new Set(s.map((r) => r.name))]);
  const df = new Map<string, number>();
  for (const r of runs) for (const n of r) df.set(n, (df.get(n) ?? 0) + 1);
  const nonPositional = new Set(scanned.flat().filter((r) => !r.positional).map((r) => r.name));
  const maxDf = Math.max(ANCHOR_MIN_MAX_DF, Math.ceil(texts.length * ANCHOR_MAX_SHARE_RATIO));
  return runs.map((r) => r.filter((n) => {
    const count = df.get(n) ?? 0;
    return (
      count >= 2 &&
      count <= maxDf &&
      n.split(' ').length >= ANCHOR_MIN_SYLLABLES &&
      nonPositional.has(n) &&
      !ANCHOR_STOPLIST.has(n)
    );
  }));
}
