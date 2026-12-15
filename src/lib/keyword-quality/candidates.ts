import { STOP_WORDS, GENERIC_PHRASES } from '../keyword-extractor';
import { MAX_CANDIDATE_WORDS, MAX_CANDIDATES_PER_TEXT } from './config';
import type { Lexicon } from './lexicon';
import { segment, type Token } from './segmenter';

// Clause-tail filter: words that, inside or at the end of a multi-word
// candidate, mark it as a clause fragment ("tràng an được vinh", "vib đạt",
// "giảm còn 139") rather than a topic.
const CLAUSE_INTERIOR_WORDS = new Set(['được', 'bị', 'là', 'đã', 'sẽ', 'còn', 'đạt', 'nhưng']);
const CLAUSE_TAIL_WORDS = new Set(['còn', 'đạt', 'ở', 'gần', 'ngày', 'sau', 'đến', 'được']);
const BARE_NUMBER = /^\d+(?:[.,/]\d+)*%?$/;

// Conjunctions and aspect/degree adverbs only join or modify the words
// around them, so a candidate starting or ending on one was cut mid-clause
// ("nhưng nhà đất", "vàng sắp" — production 2026-12-14).
const EDGE_FUNCTION_WORDS = new Set([
  'nhưng', 'mà', 'hay', 'hoặc', 'vì', 'nếu', 'sắp', 'vẫn', 'cũng', 'đang', 'vừa', 'rất', 'đều',
]);

// Money/quantity words. An amount ("1,8 tỷ đồng", "hơn 52 tỉ") says how
// much, not what happened, so it is never a topic alone, and a trailing
// amount only belongs to the topic after an entity ("vietlott 52 tỷ đồng",
// not "bảo vệ 3.000 tỷ").
const AMOUNT_UNITS = new Set([
  'tỷ', 'tỉ', 'triệu', 'nghìn', 'ngàn', 'trăm', 'đồng', 'usd', 'đô', 'lượng', 'chỉ', 'phần', 'lần', 'kg', 'tấn', 'lít', 'm2',
]);
const AMOUNT_QUALIFIERS = new Set(['hơn', 'gần', 'khoảng', 'trên', 'dưới', 'chừng', 'gấp', 'kiếm']);

const MAX_SYLLABLES_AFTER_LEADING_NUMBER = 4;

function syllables(window: Token[]): string[] {
  // "đồng/kg" counts as two unit syllables.
  return window.flatMap((t) => t.text.split(/[ /]/));
}

function isAmountSyllable(s: string): boolean {
  return BARE_NUMBER.test(s) || AMOUNT_UNITS.has(s);
}

// Index (in syllables) where a trailing "number + units" run starts, or -1.
function trailingAmountStart(sylls: string[]): number {
  let i = sylls.length;
  while (i > 0 && AMOUNT_UNITS.has(sylls[i - 1])) i--;
  if (i === sylls.length || i === 0 || !BARE_NUMBER.test(sylls[i - 1])) return -1;
  i--;
  while (i > 0 && isAmountSyllable(sylls[i - 1])) i--;
  return i;
}

function isAmountFragment(window: Token[]): boolean {
  const sylls = syllables(window);
  // Units alone ("tỷ đô", "triệu đồng") or a phrase opening on a unit whose
  // number was cut off ("tỉ đồng mở đường"). Checked on the first whole
  // token, so words like "đồng bằng" or "đô thị" are unaffected.
  if (sylls.every((s) => isAmountSyllable(s) || AMOUNT_QUALIFIERS.has(s))) return true;
  if (window[0].text.split(/[ /]/).every((s) => AMOUNT_UNITS.has(s))) return true;
  const start = trailingAmountStart(sylls);
  if (start < 0) return false;
  const before = sylls.slice(0, start).filter((s) => !AMOUNT_QUALIFIERS.has(s));
  if (before.length === 0) return true;
  // Find the token holding the last syllable before the amount.
  let count = 0;
  for (const token of window) {
    count += token.text.split(/[ /]/).length;
    if (count >= start) return !token.isEntity;
  }
  return true;
}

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
  const first = window[0].text;
  const last = window[window.length - 1].text;
  if (STOP_WORDS.has(first) || STOP_WORDS.has(last)) return false;
  if (EDGE_FUNCTION_WORDS.has(first) || EDGE_FUNCTION_WORDS.has(last)) return false;
  if (isAmountFragment(window)) return false;
  // A short phrase opening on a count ("20 chuyến bay", "3 năm trạm",
  // "2027 nghe") is a headline fragment; a long one can still name an event
  // ("80 năm ngày toàn quốc kháng chiến").
  if (BARE_NUMBER.test(first) && syllables(window).length <= MAX_SYLLABLES_AFTER_LEADING_NUMBER) return false;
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
