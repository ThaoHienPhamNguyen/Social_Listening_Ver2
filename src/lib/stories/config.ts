// RSS stories (docs/superpowers/specs/2026-12-21-rss-stories-design.md).
// Starting values from the 2026-12-21 spike over 12-14..12-20: 0.90/0.85
// mixed unrelated news into one group, 0.92/0.87 did not. Re-tune with
// `npm run eval-stories` and record the result in the design doc.

/** Two titles are one story at this cosine on their own. */
export const STORY_STRONG = 0.92;
/** ...or at this cosine when they also share a proper name. */
export const STORY_ANCHORED = 0.87;
/** A prior-day article / stored name belongs to a story at this cosine to its centroid. */
export const STORY_CONTINUE = 0.92;
/** Distinct newspapers needed for a story. */
export const MIN_PAPERS = 2;
/** Prior 24 h windows averaged for the baseline. */
export const BASELINE_DAYS = 7;
/** Links older than the newest RSS story link by more than this belong to an earlier run. */
export const STALE_MARGIN_MS = 15 * 60 * 1000;

// Big topics (docs/superpowers/specs/2026-12-21-rss-big-topics-design.md).
/** Distinct newspapers that must mention a name today for a big topic. */
export const TOPIC_MIN_PAPERS = 3;
/** Mean cosine of the topic's titles to their centroid; below it the name joins unrelated news. */
export const TOPIC_COHERENCE = 0.85;
/** A topic is skipped when this share of its articles already went to an earlier topic. */
export const TOPIC_MAX_REUSED_SHARE = 0.6;
/** A title naming this many names is a list (bank rates), not about any of them. */
export const TOPIC_LIST_NAMES = 4;
