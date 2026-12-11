import { STOP_WORDS, GENERIC_PHRASES } from '../keyword-extractor';
import { MAX_CANDIDATE_WORDS, MAX_CANDIDATES_PER_TEXT } from './config';
import type { Lexicon } from './lexicon';
import { segment, type Token } from './segmenter';

function isValid(window: Token[]): boolean {
  if (STOP_WORDS.has(window[0].text) || STOP_WORDS.has(window[window.length - 1].text)) {
    return false;
  }
  const phrase = window.map((t) => t.text).join(' ');
  if (GENERIC_PHRASES.has(phrase)) return false;
  if (window.length === 1) {
    const t = window[0];
    const single = !t.text.includes(' ');
    if (single && !t.isEntity && !/\d/.test(t.text) && STOP_WORDS.has(t.text)) return false;
  }
  return true;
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
