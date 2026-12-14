# Event Grouping Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collapse texts about the same event (e.g. 13 articles on "Ngày của Phở 2026") into one group carrying one self-explanatory keyword whose count is the whole group.

**Architecture:** A pure `groupEvents()` step in `src/lib/keyword-quality/group-events.ts` runs inside `KeywordPipeline.runLocal` between `selectKeywords` and `canonicalize` (tier `full` only). Two texts link when their embeddings reach `EVENT_THRESHOLD` and they share at least one selected keyword. Connected components of size ≥ 2 become groups, and every member text gets `[label]`. The eval script prints the groups for human review.

**Tech Stack:** Node ≥ 22, TypeScript ESM via tsx, vitest, existing `Embedder` (`@huggingface/transformers`, e5-small).

**Spec:** `docs/superpowers/specs/2026-12-14-event-grouping-design.md`

## Global Constraints

- No DB schema change, no dashboard change. No grouping across sources or across days.
- Only in tier `full`. The `dictionary-only` and `legacy-regex` tiers are unchanged.
- Over-grouping is the failure to avoid: two texts never link without a shared selected keyword.
- Label choice, in this order: (1) the keyword present in the most member texts; (2) on a tie, prefer a name-like keyword (an entity token in a member's segmentation, or containing a digit); (3) then the shorter one; (4) then first appearance in text order.
- `run()` must still never reject (the existing outer catch-all stays the safety net).
- CRLF working copy: preserve line endings, and use the Edit tool for regex edits.

## Review Focus

1. **Chained over-grouping:** A–B share "giá vàng", B–C share "lãi suất", so A, B and C (gold, a bank article, rates) become one group with a misleading label. Mitigation: linking needs similarity ≥ threshold too. Test in Task 1: a chain whose A–C similarity is low but the A–B and B–C links are both valid still groups, which documents the connected-component behavior. The eval review is the guard.
2. **A text with no selected keywords:** it can't share a keyword, so it never joins a group and stays `[]`. Test in Task 1.
3. **Single-member "groups":** no change to that text's topics. Test in Task 1.
4. **An event spread across texts that each have one unique keyword and no shared keyword:** not grouped. This is accepted (under-grouping is OK per spec) and pinned by a test in Task 1.
5. **Label tie-break determinism:** the same input always gives the same label. Test in Task 1.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/keyword-quality/group-events.ts` | Pure grouping + label choice |
| `src/lib/keyword-quality/config.ts` | `EVENT_THRESHOLD` |
| `src/lib/keyword-quality/pipeline.ts` | Call `groupEvents` in `runLocal`; expose `lastEventGroups` |
| `src/eval-keywords.ts` | New report section (d): event groups |

### Task 1: `groupEvents`

**Files:**
- Create: `src/lib/keyword-quality/group-events.ts`
- Modify: `src/lib/keyword-quality/config.ts` (add `export const EVENT_THRESHOLD = 0.9;`, starting value, tuned in Task 2)
- Test: `tests/keyword-quality/group-events.test.ts`

**Interfaces:**
- Consumes: `Embedder`, `cosine` from `embedder.ts`; `FakeEmbedder` from `tests/fakes/fake-embedder.ts`.
- Produces:

```ts
export interface EventGroup { label: string; members: number[] } // indices into texts, ascending
export interface GroupEventsOptions {
  threshold?: number;                                          // default EVENT_THRESHOLD
  isNameLike?: (keyword: string, memberIndices: number[]) => boolean; // default: /\d/.test(keyword)
}
export async function groupEvents(
  texts: string[], topicsPerText: string[][], embedder: Embedder, opts?: GroupEventsOptions
): Promise<{ topicsPerText: string[][]; groups: EventGroup[] }>;
```

`groups` lists only components of size ≥ 2. `texts` are embedded in exactly **one** `embed` call (skip the call when fewer than 2 texts have topics).

- [ ] **Step 1: Write failing tests** (FakeEmbedder vectors chosen by hand):
  - `groups texts about one event and labels it with the keyword in most members`: 4 texts mutually similar (≥ threshold), topics `[['ngày của phở','khách chọn phở'],['ngày của phở'],['triệu tô phở','ngày của phở'],['hội phở 2026','triệu tô phở']]`. Every output is `['ngày của phở']`, and `groups` is `[{label:'ngày của phở', members:[0,1,2,3]}]`.
  - `does not link similar texts that share no keyword`: 2 similar texts with disjoint topics stay unchanged, and `groups` is `[]`.
  - `does not link texts sharing a keyword when below threshold`: unchanged, `groups` is `[]`.
  - `connects a chain through shared keywords` (Review Focus 1): A–B similar and share `x`; B–C similar and share `y`. Result is one group with members `[0,1,2]`.
  - `leaves texts outside any group untouched` (Review Focus 3): a lone text keeps its topics.
  - `never groups a text with no topics` (Review Focus 2).
  - `breaks label ties by name-likeness, then length, then first appearance` (Review Focus 5): two keywords each in 2 of 2 members. With `isNameLike` true for one, that one wins. Without it, the shorter wins. With equal length, the earlier one wins.
  - `embeds texts in one call`: `embedder.calls.length === 1`.
- [ ] **Step 2: Run and verify failure:** `npx vitest run tests/keyword-quality/group-events.test.ts`. Expect FAIL (module missing).
- [ ] **Step 3: Implement.** Use union-find over pairs `i<j`, linking when cosine ≥ threshold **and** the topic sets intersect. Count each keyword's membership per text inside the group (a text counts once per keyword). Apply the label order from Global Constraints.
- [ ] **Step 4: Run and verify pass,** then run `npx tsc --noEmit -p .`.
- [ ] **Step 5: Commit:** `feat: add event grouping for keywords`

### Task 2: Pipeline integration, eval groups, tuning

**Files:**
- Modify: `src/lib/keyword-quality/pipeline.ts` (`runLocal`), `src/eval-keywords.ts`
- Test: `tests/keyword-quality/pipeline.test.ts`

**Interfaces:**
- Consumes: `groupEvents`, `EventGroup` (Task 1); `segment` (for `isNameLike`).
- Produces: on `KeywordPipeline`, `lastEventGroups: { source: string; groups: EventGroup[] } | null`, set on every `full`-tier run and `null` otherwise.

- [ ] **Step 1: Write failing pipeline tests:**
  - `collapses an event to one keyword in the full tier`: fake embedder makes 3 texts similar, and their selected topics share a keyword. All 3 outputs equal the label, and `lastEventGroups.groups.length === 1`.
  - `dictionary-only tier does not group`: a throwing embedder gives the existing dictionary-only output, unchanged, with `lastEventGroups === null`.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.** In `runLocal`, call `groupEvents(texts, selected, embedder, { isNameLike })` right after `selectKeywords`, and pass its `topicsPerText` to `canonicalize`. `isNameLike(k, members)` is true if `/\d/.test(k)` or any member text's `segment(text, lexicon)` has a token with `isEntity` and `text === k`. Set `lastEventGroups`. Leave error handling unchanged (a grouping throw falls to the existing dictionary-only catch).
- [ ] **Step 4: Eval section (d).** `src/eval-keywords.ts` prints `## (d) Event groups` after (c): for every group with ≥ 3 members, the label, member count, and up to 8 member titles. Sort by member count descending, and show at most 25 groups.
- [ ] **Step 5: Run** `npx vitest run` (full suite) and `npx tsc --noEmit -p .`. Expect all green.
- [ ] **Step 6: Tune.** Run `set -a && . ./.env && set +a && npm run eval-keywords -- 2026-12-13 2026-11-12`. Check that the phở articles form one group (or two large ones) labelled `ngày của phở` or `hội phở 2026`, and that no group mixes clearly different events. Adjust `EVENT_THRESHOLD` (try 0.88–0.93) until that holds, re-running the eval each time. Record the chosen value and the reason in a comment next to the constant.
- [ ] **Step 7: Commit:** `feat: group keywords by event in the local pipeline`
