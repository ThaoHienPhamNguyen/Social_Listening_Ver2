import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAX_WORD_SYLLABLES } from './config';
import { normalizeToneMarks } from './tone-marks';

export interface Lexicon {
  has(word: string): boolean;
  maxWordSyllables: number;
}

function normalize(word: string): string {
  return normalizeToneMarks(word).toLowerCase().trim().replace(/\s+/g, ' ');
}

export function buildLexicon(words: Iterable<string>): Lexicon {
  const set = new Set<string>();
  let max = 1;
  for (const raw of words) {
    const w = normalize(raw);
    if (!w) continue;
    set.add(w);
    max = Math.max(max, w.split(' ').length);
  }
  return {
    has: (word) => set.has(normalize(word)),
    maxWordSyllables: Math.min(max, MAX_WORD_SYLLABLES),
  };
}

const DEFAULT_PATH = 'data/vi-words.txt';
const cache = new Map<string, Lexicon>();

export function loadLexicon(path: string = DEFAULT_PATH): Lexicon {
  const abs = resolve(path);
  let lx = cache.get(abs);
  if (!lx) {
    lx = buildLexicon(readFileSync(abs, 'utf8').split(/\r?\n/));
    cache.set(abs, lx);
  }
  return lx;
}
