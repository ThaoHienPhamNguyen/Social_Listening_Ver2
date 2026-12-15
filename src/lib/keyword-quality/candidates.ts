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
  'nhưng', 'mà', 'hay', 'hoặc', 'vì', 'nếu', 'sắp', 'vẫn', 'cũng', 'đang', 'vừa', 'rất', 'đều', 'bị',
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

// Negation and modal words open a predicate, so a candidate holding one is
// a subject cut mid-sentence ("song hye kyo không ngờ", "doanh nghiệp cần
// bỏ"). Checked on each token's first syllable so the lexicon's compounds
// ("không ngờ", "chưa từng") are caught too; nouns that merely start with
// one of these syllables are listed in PREDICATE_START_NOUNS.
const PREDICATE_START_SYLLABLES = new Set([
  'không', 'chưa', 'chẳng', 'chả', 'cần', 'muốn', 'phải', 'hãy', 'đừng', 'nỡ',
]);
const PREDICATE_START_NOUNS = new Set([
  'không gian', 'không khí', 'không quân', 'không lưu', 'không phận', 'không trung', 'không ảnh',
  'cần sa', 'cần cẩu', 'cần câu', 'cần trục', 'phải chăng',
]);

const PREDICATE_WORDS = new Set(['có thể', 'không thể', 'cần phải', 'nên']);

function hasPredicateWord(window: Token[]): boolean {
  return window.some(
    (t) =>
      PREDICATE_WORDS.has(t.text) ||
      (!t.isEntity &&
      PREDICATE_START_SYLLABLES.has(t.text.split(' ')[0]) &&
      !PREDICATE_START_NOUNS.has(t.text))
  );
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

// Closed-class words that need something after them — causal/purpose
// prepositions and prefixes ("năm 2026 khiến", "công ty ai do", "chạy đua
// đón siêu" — production 2026-12-15) — or before them ("nhất năm").
const NEEDS_FOLLOWER = new Set(['khiến', 'do', 'bởi', 'nhằm', 'giúp', 'nhờ', 'bằng', 'như', 'giữa', 'dù', 'tuy', 'siêu', 'cực', 'phó', 'cựu']);
const NEEDS_PRECEDER = new Set(['nhất', 'khiến', 'nhằm', 'bởi', 'hơn', 'do']);
// Time words alone ("năm", "tháng") are never a topic.
const LONE_TIME_WORDS = new Set(['năm', 'tháng', 'ngày', 'tuần', 'quý', 'hôm nay', 'hôm qua']);

function isValid(window: Token[]): boolean {
  const first = window[0].text;
  const last = window[window.length - 1].text;
  if (NEEDS_FOLLOWER.has(last) || NEEDS_PRECEDER.has(first)) return false;
  if (window.length === 1 && LONE_TIME_WORDS.has(first)) return false;
  if (STOP_WORDS.has(first) || STOP_WORDS.has(last)) return false;
  if (EDGE_FUNCTION_WORDS.has(first) || EDGE_FUNCTION_WORDS.has(last)) return false;
  if (isAmountFragment(window)) return false;
  if (hasPredicateWord(window)) return false;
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

// Event labels are built from shared title words (event-label.ts), not from
// candidate windows, so they get the same fragment check here (production
// 2026-12-15: "6 triệu tỷ đồng", "bị thu hồi danh hiệu", "warren buffett để
// lại"). A label has no capitalization left, so a word missing from the
// dictionary ("vietlott") stands in for a name.
export function isTopicPhrase(phrase: string, lexicon: Lexicon): boolean {
  const tokens = segment(phrase, lexicon)
    .flat()
    .map((t) => ({
      ...t,
      isEntity: t.isEntity || (!lexicon.has(t.text) && !BARE_NUMBER.test(t.text) && !AMOUNT_UNITS.has(t.text)),
    }));
  return tokens.length > 0 && isValid(tokens);
}

interface Occurrence {
  phrase: string;
  /** The valid candidate one token longer on the left/right, if any. */
  leftExtension: string | null;
  rightExtension: string | null;
}

const phraseOf = (window: Token[]) => window.map((t) => t.text).join(' ');

function validExtension(clause: Token[], start: number, end: number): string | null {
  if (start < 0 || end > clause.length || end - start > MAX_CANDIDATE_WORDS) return null;
  const window = clause.slice(start, end);
  return isValid(window) ? phraseOf(window) : null;
}

function candidateOccurrences(text: string, lexicon: Lexicon): Occurrence[] {
  const seen = new Set<string>();
  const out: Occurrence[] = [];
  for (const clause of segment(text, lexicon)) {
    for (let i = 0; i < clause.length; i++) {
      for (let n = 1; n <= MAX_CANDIDATE_WORDS && i + n <= clause.length; n++) {
        const window = clause.slice(i, i + n);
        if (!isValid(window)) continue;
        const phrase = phraseOf(window);
        if (seen.has(phrase)) continue;
        seen.add(phrase);
        out.push({
          phrase,
          leftExtension: validExtension(clause, i - 1, i + n),
          rightExtension: validExtension(clause, i, i + n + 1),
        });
        if (out.length >= MAX_CANDIDATES_PER_TEXT) return out;
      }
    }
  }
  return out;
}

export function generateCandidates(text: string, lexicon: Lexicon): string[] {
  return candidateOccurrences(text, lexicon).map((o) => o.phrase);
}

// Corpus-level boundary check: a phrase that, every time it occurs (in 2+
// texts), sits next to the same word is a piece of a longer phrase ("màu văn
// hóa" always inside "sắc màu văn hóa" — production 2026-12-14). It is
// dropped in favour of that longer phrase, which is a candidate too. Phrases
// seen once are left alone: one occurrence says nothing about boundaries.
export function generateCandidatesForTexts(texts: string[], lexicon: Lexicon): string[][] {
  const perText = texts.map((t) => candidateOccurrences(t, lexicon));
  const byPhrase = new Map<string, Occurrence[]>();
  for (const occ of perText.flat()) {
    const list = byPhrase.get(occ.phrase) ?? [];
    list.push(occ);
    byPhrase.set(occ.phrase, list);
  }
  const embedded = new Set<string>();
  for (const [phrase, occs] of byPhrase) {
    if (occs.length < 2) continue;
    const sameSide = (pick: (o: Occurrence) => string | null) =>
      occs.every((o) => pick(o) !== null && pick(o) === pick(occs[0]));
    if (sameSide((o) => o.leftExtension) || sameSide((o) => o.rightExtension)) embedded.add(phrase);
  }
  return perText.map((occs) => occs.map((o) => o.phrase).filter((p) => !embedded.has(p)));
}
