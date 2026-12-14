export const MAX_WORD_SYLLABLES = 4;
export const MAX_CANDIDATE_WORDS = 3;
export const MAX_CANDIDATES_PER_TEXT = 60;
export const MAX_TOPICS_PER_TEXT = 3;
// Starting values; tuned in Task 10.
export const MIN_SCORE = 0.8;
export const MMR_LAMBDA = 0.7;
export const MERGE_THRESHOLD = 0.92;
export const CANONICAL_LOOKBACK_DAYS = 7;
export const DEFAULT_MODEL_ID = 'Xenova/multilingual-e5-small';
export const EVENT_THRESHOLD = 0.88; // tuned 2026-12-14 on 12-13 + 11-12 evals: 0.90 left the phở event ungrouped; 0.84-0.88 give identical groups with no mixed events, so the highest of those (most conservative) is kept. Phở is capped by the shared-keyword requirement, not the threshold.
// Extra similarity an anchor-only link (shared proper name, no shared selected
// keyword) needs on top of EVENT_THRESHOLD: formulaic headlines naming the same
// leader or city are different events (review 2026-12-14).
export const ANCHOR_EXTRA_THRESHOLD = 0.03;
