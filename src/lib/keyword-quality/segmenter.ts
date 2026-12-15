import type { Lexicon } from './lexicon';
import { normalizeToneMarks } from './tone-marks';
import { STOP_WORDS } from '../keyword-extractor';

export interface Token {
  text: string;
  isEntity: boolean;
}

// Clause breaks: same as the legacy extractor plus '|' (YouTube titles). A '.'
// only breaks a clause when it ends a sentence (followed by whitespace/end), so
// internal dots survive inside tokens ("a.p", "1.5").
export const CLAUSE_BREAK = /[!?:;\n|]|\.(?=\s|$)/;
const ALL_CAPS_RATIO = 0.6;

export function cleanToken(raw: string): string {
  return raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

export function isCapitalized(t: string): boolean {
  return /^\p{Lu}/u.test(t);
}

function isNumeric(t: string): boolean {
  return /^\d+(?:[/.,]\d+)*$/.test(t);
}

function isFullyUpper(t: string): boolean {
  return t === t.toUpperCase() && t !== t.toLowerCase();
}

function isMostlyUpper(tokens: string[]): boolean {
  const lettered = tokens.filter((t) => /\p{L}/u.test(t));
  if (lettered.length === 0) return false;
  return lettered.filter(isFullyUpper).length / lettered.length >= ALL_CAPS_RATIO;
}

// Title Case clauses (common in YouTube titles and tags: "Tuyệt Phẩm Bolero
// Siêu Ngọt Ngào ...") carry no proper-noun signal either — every word is
// capitalized, so the whole clause would otherwise become one giant entity
// token. Judged by how FEW lowercase words remain, not by the share of
// capitalized ones: Vietnamese names are multi-syllable, so an ordinary
// sentence-case headline ("Thủ tướng Phạm Minh Chính làm việc tại Hà Nội")
// can easily be 60% capitalized while still being full of lowercase words.
// Only applied from TITLE_CASE_MIN_TOKENS up, so a short clause that is just a
// name ("Quân A.P", "Godzilla x Kong") keeps its entity run.
const TITLE_CASE_MIN_TOKENS = 4;
const TITLE_CASE_MAX_LOWER_RATIO = 0.15;

function isTitleCase(tokens: string[]): boolean {
  const lettered = tokens.filter((t) => /\p{L}/u.test(t));
  if (lettered.length < TITLE_CASE_MIN_TOKENS) return false;
  const lower = lettered.filter((t) => !isCapitalized(t)).length;
  return lower / lettered.length <= TITLE_CASE_MAX_LOWER_RATIO;
}

// Whether capitalization in this clause can signal a proper noun at all.
export function hasNameSignal(tokens: string[]): boolean {
  return !isMostlyUpper(tokens) && !isTitleCase(tokens);
}

// Clause-initial words that are not part of a following name.
const CLAUSE_OPENERS = new Set([
  ...STOP_WORDS,
  'đến', 'tại', 'khi', 'sau', 'trước', 'giữa', 'trong', 'ngoài', 'ở', 'nhưng', 'vì', 'nếu', 'dù',
  'ông', 'bà', 'anh', 'chị', 'cô', 'chú', 'em', 'bé', 'cháu', 'cụ', 'nữ', 'nam', 'tỉnh', 'thành', 'phố', 'quận', 'huyện', 'xã', 'phường',
]);

function segmentClause(raw: string, lexicon: Lexicon): Token[] {
  const orig = raw.split(/\s+/).map(cleanToken).filter(Boolean);
  const out: Token[] = [];
  if (orig.length === 0) return out;
  const lower = orig.map((t) => t.normalize('NFC').toLowerCase());
  const detectEntities = hasNameSignal(orig);

  // Mark entity runs (a clause's first word never starts a run; digits may continue one).
  const entityEnd = new Map<number, number>(); // start index -> exclusive end
  if (detectEntities) {
    let start = -1;
    for (let i = 1; i <= orig.length; i++) {
      const t = i < orig.length ? orig[i] : '';
      const continues = start >= 0 && isNumeric(t);
      if (t && (isCapitalized(t) || continues)) {
        if (start < 0) start = i;
      } else if (start >= 0) {
        entityEnd.set(start, i);
        start = -1;
      }
    }
  }

  const maxLen = lexicon.maxWordSyllables;

  // A clause's first word is capitalized by position, so it never starts a run
  // above; but when the next word starts one, the first word is usually the
  // name's first syllable ("Lâm Đồng phát triển..." gave "đồng phát triển du
  // lịch" — production 2026-12-14). Joined unless the first word is an opener
  // or title ("Ông Trump", "Tại Hà Nội") or opens a dictionary word.
  const runFromSecond = entityEnd.get(1);
  if (
    runFromSecond !== undefined &&
    isCapitalized(orig[0]) &&
    !CLAUSE_OPENERS.has(lower[0]) &&
    ![...Array(Math.max(0, Math.min(maxLen, orig.length) - 1)).keys()].some((k) =>
      lexicon.has(lower.slice(0, k + 2).join(' '))
    )
  ) {
    entityEnd.delete(1);
    entityEnd.set(0, runFromSecond);
  }

  // A lone capitalized syllable that forms a dictionary word with its
  // neighbour is a capitalized common word, not a name ("Điểm đến Di sản":
  // "Di" + "sản" — production 2026-12-14 gave "điểm đến di"). Multi-syllable
  // runs are kept: they are almost always real names.
  for (const [st, e] of [...entityEnd]) {
    if (e - st !== 1) continue;
    for (let l = 2; l <= maxLen; l++) {
      const spans = [st - l + 1, st].some(
        (j) => j >= 0 && j + l <= orig.length && lexicon.has(lower.slice(j, j + l).join(' '))
      );
      if (spans) {
        entityEnd.delete(st);
        break;
      }
    }
  }

  // A lexicon word starting at the clause's first token takes precedence over an
  // entity run beginning inside it (title-case "Ngân Hàng Nhà Nước").
  for (let l = Math.min(maxLen, orig.length); l >= 2; l--) {
    if (!lexicon.has(lower.slice(0, l).join(' '))) continue;
    for (const [st, e] of [...entityEnd]) {
      if (st > 0 && st < l) {
        entityEnd.delete(st);
        if (e > l) entityEnd.set(l, e);
      }
    }
    break;
  }
  let i = 0;
  while (i < orig.length) {
    const end = entityEnd.get(i);
    if (end !== undefined) {
      out.push({ text: lower.slice(i, end).join(' '), isEntity: true });
      i = end;
      continue;
    }
    // Longest dictionary match, not running into the next entity run.
    let limit = Math.min(maxLen, orig.length - i);
    for (let k = 1; k < limit; k++) {
      if (entityEnd.has(i + k)) {
        limit = k;
        break;
      }
    }
    let len = 1;
    for (let l = limit; l >= 2; l--) {
      if (lexicon.has(lower.slice(i, i + l).join(' '))) {
        len = l;
        break;
      }
    }
    out.push({ text: lower.slice(i, i + len).join(' '), isEntity: false });
    i += len;
  }
  return out;
}

export function segment(text: string, lexicon: Lexicon): Token[][] {
  // NFC first: cleanToken would strip a trailing NFD combining mark ("Phở").
  // Tone placement is unified too (see tone-marks.ts).
  return normalizeToneMarks(text)
    .split(CLAUSE_BREAK)
    .map((clause) => segmentClause(clause, lexicon))
    .filter((c) => c.length > 0);
}
