import { STOP_WORDS, GENERIC_PHRASES } from '../keyword-extractor';
import { MAX_CANDIDATE_WORDS, MAX_CANDIDATES_PER_TEXT } from './config';
import type { Lexicon } from './lexicon';
import { segment, type Token } from './segmenter';

// Clause-tail filter: words that, inside or at the end of a multi-word
// candidate, mark it as a clause fragment ("tràng an được vinh", "vib đạt",
// "giảm còn 139") rather than a topic.
const CLAUSE_INTERIOR_WORDS = new Set(['được', 'bị', 'là', 'đã', 'sẽ', 'còn', 'đạt']);
const CLAUSE_TAIL_WORDS = new Set(['còn', 'đạt', 'ở', 'gần', 'ngày', 'sau', 'đến', 'được']);
const BARE_NUMBER = /^\d+(?:[.,/]\d+)*%?$/;

function isClauseFragment(window: Token[]): boolean {
  if (window.length < 2) return false;
  for (let i = 1; i < window.length - 1; i++) {
    if (CLAUSE_INTERIOR_WORDS.has(window[i].text)) return true;
  }
  const last = window[window.length - 1].text;
  if (CLAUSE_TAIL_WORDS.has(last)) return true;
  // A trailing number/date belongs to the topic only after an entity ("apec 2027").
  return BARE_NUMBER.test(last) && !window[window.length - 2].isEntity;
}

function isValid(window: Token[]): boolean {
  if (STOP_WORDS.has(window[0].text) || STOP_WORDS.has(window[window.length - 1].text)) {
    return false;
  }
  // A number or date alone ("2026", "7,3%", "10/12") is never a topic.
  if (window.length === 1 && BARE_NUMBER.test(window[0].text)) return false;
  const phrase = window.map((t) => t.text).join(' ');
  if (GENERIC_PHRASES.has(phrase)) return false;
  return !isClauseFragment(window);
}

export function generateCandidates(text: string, lexicon: Lexicon): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const clause of segment(text, lexicon)) {
    for (let i = 0; i < clause.length; i++) {
      for (let n = 1; n <= MAX_CANDIDATE_WORDS && i + n <= clause.length; n++) {
        const window = clause.slice(i, i + n);
        if (!isValid(window)) continue;
        const phrase = window.map((t) => t.text).join(' ');
        if (seen.has(phrase)) continue;
        seen.add(phrase);
        out.push(phrase);
        if (out.length >= MAX_CANDIDATES_PER_TEXT) return out;
      }
    }
  }
  return out;
}
