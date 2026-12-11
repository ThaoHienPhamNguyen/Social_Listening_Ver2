import type { Lexicon } from './lexicon';

export interface Token {
  text: string;
  isEntity: boolean;
}

// Clause breaks: same as the legacy extractor plus '|' (YouTube titles). A '.'
// only breaks a clause when it ends a sentence (followed by whitespace/end), so
// internal dots survive inside tokens ("a.p", "1.5").
const CLAUSE_BREAK = /[!?:;\n|]|\.(?=\s|$)/;
const ALL_CAPS_RATIO = 0.6;

function cleanToken(raw: string): string {
  return raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

function isCapitalized(t: string): boolean {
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

function segmentClause(raw: string, lexicon: Lexicon): Token[] {
  const orig = raw.split(/\s+/).map(cleanToken).filter(Boolean);
  const out: Token[] = [];
  if (orig.length === 0) return out;
  const lower = orig.map((t) => t.normalize('NFC').toLowerCase());
  const detectEntities = !isMostlyUpper(orig);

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
  return text
    .split(CLAUSE_BREAK)
    .map((clause) => segmentClause(clause, lexicon))
    .filter((c) => c.length > 0);
}
