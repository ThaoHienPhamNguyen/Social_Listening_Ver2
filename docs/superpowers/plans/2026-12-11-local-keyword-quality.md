# Local Keyword Quality Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the syllable-bigram keyword extractor with a free, local pipeline (Vietnamese dictionary segmentation → candidate phrases → embedding-based selection → cross-text canonicalization) that runs with or without OpenAI, for RSS, YouTube, Threads and Facebook.

**Architecture:** A new `src/lib/keyword-quality/` module exposes one `KeywordPipeline.run(source, texts)` that every source calls once per run with *all* its texts, getting back canonical topics per text. OpenAI output (when available) is merged in as extra candidates and scored the same way. The pipeline degrades in tiers (full → dictionary-only → legacy regex) and records degradations so the runner can fail the job. Everything sits behind `KEYWORD_PIPELINE=local`; when unset, today's code paths run unchanged.

**Tech Stack:** Node ≥ 22, TypeScript ESM run by `tsx`, vitest, `@huggingface/transformers` 4.x (ONNX, CPU), Supabase JS, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-11-local-keyword-quality-design.md`

## Global Constraints

- No paid API calls added. The model and word list must be MIT / Apache-2.0 / BSD / CC0 / CC-BY only. No GPL, CC-BY-SA, research-only or unlicensed sources.
- No DB schema change and no dashboard change. `candidate_topics` stays one row per `keyword`.
- Feature flag: env `KEYWORD_PIPELINE`. Only the exact value `local` enables the new path. Anything else, or unset, keeps today's behavior byte-for-byte.
- A model load or inference failure must never stop `discover` from writing data (tier fallback).
- Added runtime per `discovery-ingest` run: ≤ ~10 minutes on `ubuntu-latest`.
- Every place a keyword is persisted (`candidate_topics`, `topic_article_data`, `topic_social_data.keyword`, `facebook_page_data.keyword`) uses the canonical keyword from the same pipeline run.
- AI failure is a `::warning::`, not a job failure. After the first AI failure in a run, AI is not called again in that run.
- Pipeline degradation (not tier `full`) must make the job exit non-zero, while still writing data.
- Files in this repo use CRLF in the working copy (`core.autocrlf=true`). Edit tools must preserve existing line endings.

## Review Focus

1. **ALL-CAPS titles** (common on YouTube: `3 PHẢI 6 ĐỪNG | QUÂN A.P`): the proper-noun run logic must not swallow the whole title as one entity. Expect normal candidates. Test in Task 2.
2. **Text without diacritics or in English** (`3 phai 6 dung official mv`, `blox fruits sea 4 update`): unknown syllables fall back to 1-syllable words. Expect candidates and no crash. Test in Task 2.
3. **Empty / whitespace / emoji-only / punctuation-only text**: expect `[]` for that text, with positional alignment kept for the others. Tests in Tasks 2, 4 and 6.
4. **Very long Threads/Facebook posts**: the candidate count per text is capped (`MAX_CANDIDATES_PER_TEXT`), so one post can't blow up embedding time. Test in Task 2.
5. **Name instability across runs**: a group that matches a keyword stored in the last 7 days must reuse that exact string, even when another variant is more frequent today. Test in Task 5.

---

## File Structure

| File | Responsibility |
|---|---|
| `data/vi-words.txt` (+ `data/vi-words.SOURCE.md`) | Vietnamese word list, one lowercase word per line, plus its source, licence and retrieval date |
| `src/lib/keyword-quality/config.ts` | Tunable constants (single place to change thresholds) |
| `src/lib/keyword-quality/lexicon.ts` | Build/load lexicon |
| `src/lib/keyword-quality/segmenter.ts` | Longest-match segmentation + entity runs |
| `src/lib/keyword-quality/candidates.ts` | Candidate phrase generation + filters |
| `src/lib/keyword-quality/embedder.ts` | `Embedder` interface, transformers.js adapter, `cosine` |
| `src/lib/keyword-quality/select.ts` | Per-text MMR selection |
| `src/lib/keyword-quality/canonicalize.ts` | Cross-text grouping + stable naming |
| `src/lib/keyword-quality/pipeline.ts` | Tiers, AI merge, degradation tracking, factory |
| `tests/fakes/fake-embedder.ts` | Deterministic embedder for tests |
| `src/eval-keywords.ts` | Offline side-by-side comparison report |

---

### Task 1: Word list (licence gate) and lexicon

**Files:**
- Create: `data/vi-words.txt`, `data/vi-words.SOURCE.md`, `src/lib/keyword-quality/config.ts`, `src/lib/keyword-quality/lexicon.ts`
- Test: `tests/keyword-quality/lexicon.test.ts`

**Interfaces:**
- Produces: `interface Lexicon { has(word: string): boolean; maxWordSyllables: number }`, `buildLexicon(words: Iterable<string>): Lexicon`, `loadLexicon(path?: string): Lexicon` (default `data/vi-words.txt`, cached after first load).
- Produces (`config.ts`): `MAX_WORD_SYLLABLES = 4`, `MAX_CANDIDATE_WORDS = 3`, `MAX_CANDIDATES_PER_TEXT = 60`, `MAX_TOPICS_PER_TEXT = 3`, `MIN_SCORE = 0.8`, `MMR_LAMBDA = 0.7`, `MERGE_THRESHOLD = 0.92`, `CANONICAL_LOOKBACK_DAYS = 7`, `DEFAULT_MODEL_ID = 'Xenova/multilingual-e5-small'`. The numeric thresholds are starting values, tuned in Task 10.

- [ ] **Step 1: Find a permissively licensed Vietnamese word list containing multi-syllable compounds** (e.g. it must contain `nhà đầu tư`, `tăng trưởng`, `tài chính`, `lãi suất`). Read the actual LICENSE of each candidate source.
  **STOP condition:** if no source meets the Global Constraints licence rule with ≥ 20k entries including compounds, stop and report the candidates found and their licences to the user. Do not continue Task 1.
- [ ] **Step 2: Normalize into `data/vi-words.txt`** (NFC, lowercase, trimmed, deduped, only entries of 1–4 syllables). Write `data/vi-words.SOURCE.md` with the URL, licence name, attribution text and retrieval date.
- [ ] **Step 3: Write failing tests**

```ts
it('reports compound words and their max length', () => {
  const lx = buildLexicon(['nhà', 'nhà đầu tư', 'tăng trưởng']);
  expect(lx.has('nhà đầu tư')).toBe(true);
  expect(lx.has('nhà đầu')).toBe(false);
  expect(lx.maxWordSyllables).toBe(3);
});
it('normalizes case and Unicode form on build and lookup', () => {
  const lx = buildLexicon(['Tăng Trưởng'.normalize('NFD')]);
  expect(lx.has('tăng trưởng')).toBe(true);
});
it('loads the committed word list with real compounds', () => {
  const lx = loadLexicon();
  for (const w of ['nhà đầu tư', 'tăng trưởng', 'tài chính', 'lãi suất']) expect(lx.has(w)).toBe(true);
});
```

- [ ] **Step 4: Run and verify failure.** Run `npx vitest run tests/keyword-quality/lexicon.test.ts`. Expect FAIL (module not found).
- [ ] **Step 5: Implement `lexicon.ts` and `config.ts`.** `maxWordSyllables` is capped at `MAX_WORD_SYLLABLES`.
- [ ] **Step 6: Run and verify pass.** Same command, expect PASS.
- [ ] **Step 7: Commit:** `git add data src/lib/keyword-quality tests/keyword-quality && git commit -m "feat: add Vietnamese lexicon for keyword segmentation"`

### Task 2: Segmenter and candidate generation

**Files:**
- Create: `src/lib/keyword-quality/segmenter.ts`, `src/lib/keyword-quality/candidates.ts`
- Modify: `src/lib/keyword-extractor.ts` (export `STOP_WORDS` and `GENERIC_PHRASES`, unchanged contents)
- Test: `tests/keyword-quality/segmenter.test.ts`, `tests/keyword-quality/candidates.test.ts`

**Interfaces:**
- Consumes: `Lexicon`, `buildLexicon`, the config constants.
- Produces: `interface Token { text: string; isEntity: boolean }`, `segment(text: string, lexicon: Lexicon): Token[][]` (one array per clause; clause breaks reuse `CLAUSE_BREAK` semantics `/[.!?:;\n|]/`, adding `|` for YouTube titles); `generateCandidates(text: string, lexicon: Lexicon): string[]` (lowercase, deduped, ≤ `MAX_CANDIDATES_PER_TEXT`).

- [ ] **Step 1: Write failing tests**

```ts
const lx = buildLexicon(['nhà đầu tư', 'tăng trưởng', 'tài chính', 'lãi suất', 'giảm', 'ngân hàng', 'tiếp tục']);
it('segments by longest dictionary match, never splitting a compound', () => {
  expect(segment('tăng trưởng tài chính', lx)[0].map((t) => t.text)).toEqual(['tăng trưởng', 'tài chính']);
});
it('keeps a mid-clause capitalized run as one entity token', () => {
  const toks = segment('Cổ phiếu Ngân Hàng Sacombank giảm', lx)[0];
  expect(toks.find((t) => t.isEntity)?.text).toBe('ngân hàng sacombank');
});
it('never yields a candidate that crosses a word boundary', () => {
  const c = generateCandidates('Nhà đầu tư lo tăng trưởng tài chính chậm lại', lx);
  expect(c).toContain('nhà đầu tư');
  expect(c).toContain('tăng trưởng tài chính');
  expect(c).not.toContain('nhà đầu');
  expect(c).not.toContain('trưởng tài');
});
it('drops candidates starting or ending with a stop word, and generic phrases alone', () => {
  const c = generateCandidates('Ngân hàng tiếp tục giảm lãi suất của khách', lx);
  expect(c.some((p) => /^(của|và|là)\b|\b(của|và|là)$/.test(p))).toBe(false);
  expect(c).not.toContain('kinh doanh');
});
// Review Focus 1
it('does not treat an ALL-CAPS title as one entity', () => {
  const c = generateCandidates('3 PHẢI 6 ĐỪNG | QUÂN A.P OFFICIAL MV', lx);
  expect(c).not.toContain('3 phải 6 đừng quân a.p official mv');
  expect(c.length).toBeGreaterThan(0);
});
// Review Focus 2
it('handles undiacritized and English text without crashing', () => {
  expect(generateCandidates('3 phai 6 dung official mv', lx).length).toBeGreaterThan(0);
  expect(generateCandidates('blox fruits sea 4 update', lx)).toContain('blox fruits');
});
// Review Focus 3
it('returns [] for empty, emoji-only and punctuation-only text', () => {
  for (const t of ['', '   ', '🔥🔥🔥', '...!!!']) expect(generateCandidates(t, lx)).toEqual([]);
});
// Review Focus 4
it('caps candidates per text', () => {
  const long = Array.from({ length: 400 }, (_, i) => `từ${i}`).join(' ');
  expect(generateCandidates(long, lx).length).toBeLessThanOrEqual(60);
});
```

- [ ] **Step 2: Run and verify failure.** `npx vitest run tests/keyword-quality`, expect FAIL.
- [ ] **Step 3: Implement.** Rules the tests don't fully pin:
  - Entity detection is skipped for a clause when ≥ 60% of its letter-bearing tokens are fully uppercase.
  - Tokens are stripped of surrounding punctuation, but internal `.` is kept (`a.p`).
  - Candidates are 1..`MAX_CANDIDATE_WORDS` consecutive tokens within a clause. A 1-word candidate made of a single syllable is kept only if it is an entity, contains a digit, or is not in `STOP_WORDS`.
  - The cap keeps the earliest candidates in text order.
- [ ] **Step 4: Run and verify pass.** `npx vitest run tests/keyword-quality tests/keyword-extractor.test.ts`, expect PASS.
- [ ] **Step 5: Commit:** `feat: add dictionary segmenter and candidate generator`

### Task 3: Embedder

**Files:**
- Create: `src/lib/keyword-quality/embedder.ts`, `tests/fakes/fake-embedder.ts`
- Modify: `package.json` (add `@huggingface/transformers`), `.gitignore` (add `.cache/`)
- Test: `tests/keyword-quality/embedder.test.ts`

**Interfaces:**
- Produces: `interface Embedder { embed(texts: string[]): Promise<Float32Array[]> }` (L2-normalized, same order); `cosine(a: Float32Array, b: Float32Array): number`; `class TransformersEmbedder implements Embedder { constructor(modelId?: string, cacheDir?: string) }`. Defaults: `DEFAULT_MODEL_ID`; `process.env.HF_CACHE_DIR ?? '.cache/hf'`. Batches of 64. For e5 models, prefix every input with `"query: "` (symmetric use).
- Produces (`tests/fakes/fake-embedder.ts`): `class FakeEmbedder implements Embedder { constructor(vectors: Record<string, number[]>); calls: string[][] }`. It returns the normalized vector for each text and throws on an unknown text. The tests define meaning explicitly.

- [ ] **Step 1: Write failing tests.** `cosine` of identical normalized vectors is 1, and of orthogonal vectors is 0. `FakeEmbedder` normalizes and records calls. Add a real-model test wrapped in `describe.skipIf(!process.env.RUN_MODEL_TESTS)`: `embed(['giá vàng tăng', 'giá vàng hôm nay tăng mạnh', 'đội tuyển bóng đá'])` gives similarity(0,1) > similarity(0,2), and each vector length is within 1e-3 of 1.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: `npm install @huggingface/transformers` and implement.** Use `pipeline('feature-extraction', modelId, { dtype: 'q8' })` with `{ pooling: 'mean', normalize: true }`. Set `env.cacheDir`. Resolve the import the same defensive way as other CJS/ESM interop in this repo if `tsx` needs it (verify by running the skip-gated test locally with `RUN_MODEL_TESTS=1`).
- [ ] **Step 4: Run** `npx vitest run tests/keyword-quality/embedder.test.ts`, then `RUN_MODEL_TESTS=1 npx vitest run tests/keyword-quality/embedder.test.ts`. Both PASS. Record the model download size and the embed time for 1,000 short texts in the commit message body.
- [ ] **Step 5: Commit:** `feat: add transformers.js embedder`

### Task 4: Per-text selection (MMR)

**Files:**
- Create: `src/lib/keyword-quality/select.ts`
- Test: `tests/keyword-quality/select.test.ts`

**Interfaces:**
- Consumes: `Embedder`, `cosine`, config.
- Produces: `interface SelectOptions { maxPerText: number; minScore: number; mmrLambda: number }` and `selectKeywords(texts: string[], candidatesPerText: string[][], embedder: Embedder, opts?: Partial<SelectOptions>): Promise<string[][]>`. Output is aligned with `texts`. All texts and all unique candidates are embedded in **one** `embed` call each (dedupe candidates across texts).

- [ ] **Step 1: Write failing tests** (with `FakeEmbedder` vectors chosen by hand):
  - Keeps the candidate most similar to its text.
  - Drops candidates below `minScore`.
  - With two near-identical high candidates, MMR picks one of them plus a different one rather than both.
  - Returns `[]` for a text with no candidates, and keeps alignment.
  - Makes exactly 2 `embed` calls for 3 texts (the `calls.length` assertion).
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.** Use standard MMR: score = λ·sim(c, text) − (1−λ)·max sim(c, selected). Stop at `maxPerText` or when the best remaining sim(c, text) < `minScore`.
- [ ] **Step 4: Run and verify pass.**
- [ ] **Step 5: Commit:** `feat: add embedding-based keyword selection`

### Task 5: Canonicalization and recent-keyword lookup

**Files:**
- Create: `src/lib/keyword-quality/canonicalize.ts`
- Modify: `src/lib/candidate-topic-repository.ts` (interface + Supabase impl), `tests/fakes/fake-candidate-topic-repository.ts`
- Test: `tests/keyword-quality/canonicalize.test.ts`, `tests/fake-candidate-topic-repository.test.ts`

**Interfaces:**
- Produces: `getRecentKeywords(source: string, sinceDate: string, beforeDate: string): Promise<string[]>` on `CandidateTopicRepository` (distinct keywords, `date >= sinceDate AND date < beforeDate`, `limit(5000)`, ordered by `metric_value` desc).
- Produces: `canonicalize(topicsPerText: string[][], existingKeywords: string[], embedder: Embedder, mergeThreshold?: number): Promise<string[][]>`. The output is aligned and deduped per text.

- [ ] **Step 1: Write failing tests**
  - Variants with cosine ≥ threshold collapse to the variant present in the most texts; ties go to the shorter one.
  - Variants below the threshold stay separate.
  - A text containing two variants of one group gets the canonical keyword once.
  - *(Review Focus 5)* If any member matches an `existingKeywords` entry at ≥ threshold, the group takes that **existing string**, even when another variant is more frequent today.
  - The fake repo's `getRecentKeywords` returns distinct keywords inside the date range for that source only.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.** Grouping is greedy, in descending frequency order. Each keyword joins the first group whose representative has cosine ≥ threshold, otherwise it starts a new group. The existing-keyword match is done per group against all existing keywords (embedded in one call). Implement the Supabase method following `getRecentMetrics`'s style.
- [ ] **Step 4: Run and verify pass.**
- [ ] **Step 5: Commit:** `feat: add stable cross-text keyword canonicalization`

### Task 6: Pipeline (tiers, AI merge, degradation)

**Files:**
- Create: `src/lib/keyword-quality/pipeline.ts`
- Test: `tests/keyword-quality/pipeline.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5, `TopicExtractor` (`src/lib/topic-extractor.ts`), `extractKeywords` (legacy).
- Produces:

```ts
export type PipelineTier = 'full' | 'dictionary-only' | 'legacy-regex';
export interface KeywordPipelineDeps {
  lexicon?: Lexicon;                     // default loadLexicon()
  embedder?: Embedder;                   // default new TransformersEmbedder()
  ai?: TopicExtractor;                   // optional
  recentKeywords?: (source: string) => Promise<string[]>;
  aiChunkSize?: number;                  // default 20
}
export class KeywordPipeline {
  constructor(deps?: KeywordPipelineDeps);
  readonly degradations: string[];       // one entry per non-full run
  run(source: string, texts: string[]): Promise<{ topicsPerText: string[][]; tier: PipelineTier }>;
}
export function isLocalPipelineEnabled(env?: NodeJS.ProcessEnv): boolean; // env.KEYWORD_PIPELINE === 'local'
```

- [ ] **Step 1: Write failing tests** (fakes for the embedder, the AI and recentKeywords):
  - Full tier: the output contains only selected and canonicalized phrases, never a boundary-crossing fragment.
  - AI phrases join the candidates and are subject to `minScore` like any other (a low-scoring AI phrase is dropped).
  - If AI throws on the first chunk, the remaining chunks don't call AI (`ai.calls === 1`). Tier is still `full`. `degradations` stays empty. The `console.log` spy saw one line starting `::warning::`.
  - If the embedder throws, tier is `dictionary-only`. The output is the top `MAX_TOPICS_PER_TEXT` candidates per text, preferring entity and multi-word candidates. `degradations` has 1 entry naming the source.
  - If the lexicon load throws (inject a throwing lexicon getter), tier is `legacy-regex` and the output equals `extractKeywords` per text.
  - Empty `texts` returns `{ topicsPerText: [], tier: 'full' }` without calling the embedder.
  - `isLocalPipelineEnabled({ KEYWORD_PIPELINE: 'local' })` is true. `'LOCAL'`, `'1'` and undefined are false.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.** Order: AI chunks (with the circuit breaker) → `generateCandidates` per text, merged with AI phrases → `selectKeywords` → `canonicalize` against `recentKeywords(source)` (a lookup failure means `existing = []`, logged, not a degradation) → return. Lazily create the default embedder so the model loads only on the first run.
- [ ] **Step 4: Run and verify pass.**
- [ ] **Step 5: Commit:** `feat: add keyword pipeline with tiered fallback`

### Task 7: RSS integration and runner

**Files:**
- Modify: `src/lib/rss-topic-source.ts`, `src/run-discovery-ingest.ts`
- Test: `tests/rss-topic-source.test.ts`

**Interfaces:**
- Consumes: `KeywordPipeline`, `isLocalPipelineEnabled`, `getRecentKeywords`.
- Produces: `RssTopicSource` constructor gains an optional 5th parameter, `pipeline?: Pick<KeywordPipeline, 'run'>`. When present, the source calls `pipeline.run('rss', allTitles)` once (no chunk loop, no `extractor`) and builds link rows and `aggregateRssKeywords` input from the returned topics.

- [ ] **Step 1: Write failing tests.** With a fake pipeline returning fixed topics:
  - `run` is called once with every title.
  - Link rows and candidate keywords equal the returned topics (deduped per title).
  - Without a pipeline, existing tests pass unchanged.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.** In `run-discovery-ingest.ts`, when `isLocalPipelineEnabled()`:
  - Construct one `KeywordPipeline` with `ai` = the `OpenAiTopicExtractor` if the key is set, and `recentKeywords = (s) => repo.getRecentKeywords(s, <today−7d>, <today>)`.
  - Pass it to `RssTopicSource` (and to YouTube in Task 8).
  - After `ingestAllDiscoverySources`, log `keyword pipeline tier issues: …` and set `process.exitCode = 1` if `pipeline.degradations.length > 0`.
- [ ] **Step 4: Run** `npx vitest run` (full suite). Expect PASS.
- [ ] **Step 5: Commit:** `feat: route RSS keywords through local pipeline behind KEYWORD_PIPELINE flag`

### Task 8: YouTube integration

**Files:**
- Modify: `src/lib/youtube-source.ts`, `src/lib/aggregate-youtube-keywords.ts`, `src/run-discovery-ingest.ts`
- Test: `tests/youtube-source.test.ts`, `tests/aggregate-youtube-keywords.test.ts`

**Interfaces:**
- Produces: `aggregateYouTubeKeywords(videos: YouTubeVideoItem[], topicsPerVideo?: string[][]): RawCandidate[]`. When `topicsPerVideo` is given it replaces title extraction **and** raw tags. `YouTubeTrendingSource` constructor gains optional `pipeline?: Pick<KeywordPipeline, 'run'>`.

- [ ] **Step 1: Write failing tests.**
  - With a pipeline, the source fetches most-popular plus all seeds first, then calls `pipeline.run('youtube', texts)` once. Each text is `title + ' | ' + tags.join(' | ')`.
  - Seeded candidates keep `knownCategories: [category]`.
  - `aggregateYouTubeKeywords(videos, topics)` sums view counts per provided topic and ignores tags.
  - Without a pipeline, existing tests pass unchanged.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.** Collect `(video, category | null)` pairs, run the pipeline once, then aggregate generic and per-category groups with their slice of `topicsPerVideo`, and merge as today via `mergeCandidates`. Wire the pipeline in `run-discovery-ingest.ts`.
- [ ] **Step 4: Run the full suite.** Expect PASS.
- [ ] **Step 5: Commit:** `feat: route YouTube keywords through local pipeline`

### Task 9: Threads and Facebook integration

**Files:**
- Modify: `src/deep-crawl.ts`, `src/deep-crawl-facebook.ts`, `src/lib/aggregate-facebook-keywords.ts`, `src/run-deep-crawl.ts`, `src/run-deep-crawl-facebook.ts`
- Test: `tests/deep-crawl.test.ts`, `tests/deep-crawl-facebook.test.ts`, `tests/aggregate-facebook-keywords.test.ts`

**Interfaces:**
- Produces: `DeepCrawlDeps` and the Facebook deps gain optional `pipeline?: Pick<KeywordPipeline, 'run'>`. `aggregateFacebookKeywords(posts, category, topicsPerPost?: string[][])`.

- [ ] **Step 1: Write failing tests.** With a pipeline:
  - Threads crawls **all** categories/queries first, then calls `pipeline.run('threads', texts)` once over every post (texts truncated with the existing `MAX_EXTRACT_CHARS`).
  - Social rows use `keyword = topics[0]` from that run. Candidates are still aggregated and upserted per category.
  - Facebook: same shape with `'facebook'`, and social rows' `keyword` comes from the pipeline.
  - Without a pipeline, existing tests pass unchanged.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement.** Wire the runners when `isLocalPipelineEnabled()`, and exit non-zero on degradations as in Task 7. These jobs are paused in the workflow (`docs/superpowers/specs/2026-12-11-pause-apify.md`). Do not re-add them.
- [ ] **Step 4: Run the full suite.** Expect PASS.
- [ ] **Step 5: Commit:** `feat: route Threads and Facebook keywords through local pipeline`

### Task 10: Workflow, evaluation report, docs

**Files:**
- Modify: `.github/workflows/discovery-ingestion.yml`, `tests/discovery-workflow.test.ts`, `package.json` (script `eval-keywords`), `src/lib/article-repository.ts` (+ fake), `.gitignore` (`eval-output/`), `README.md`
- Create: `src/eval-keywords.ts`
- Test: `tests/discovery-workflow.test.ts`, `tests/fake-article-repository.test.ts`

**Interfaces:**
- Produces: `getTitlesForDate(date: string): Promise<RecentArticleTitle[]>` on `ArticleRepository` (UTC day range on `created_at`, limit 5000).
- Workflow: the `discovery-ingest` job gets an `actions/cache@v4` step for path `.cache/hf`, key `hf-${{ hashFiles('src/lib/keyword-quality/config.ts') }}`, placed before `npm run discover`. Its env gains `KEYWORD_PIPELINE: ${{ vars.KEYWORD_PIPELINE }}` and `HF_CACHE_DIR: .cache/hf`. A repository **variable**, not a commit, flips it on.

- [ ] **Step 1: Write failing tests.**
  - The workflow test asserts the cache step's `path` is `.cache/hf`.
  - It asserts the discover step's env has `KEYWORD_PIPELINE` equal to `'${{ vars.KEYWORD_PIPELINE }}'`.
  - The fake article repo's `getTitlesForDate` returns only that UTC day.
- [ ] **Step 2: Run and verify failure.**
- [ ] **Step 3: Implement** the workflow, the repo method and `src/eval-keywords.ts`.
  - Usage: `npm run eval-keywords -- 2026-10-28 2026-11-12`.
  - For each date it writes `eval-output/keywords-<date>.md` with:
    - (a) for 30 sampled titles, side by side: legacy `extractKeywords`, stored AI keywords from `topic_article_data` for that title/date (or "—"), and the new pipeline.
    - (b) the top-20 keywords by article count for legacy vs new.
    - (c) metrics: fragment rate in the top 20 (a keyword whose boundaries don't align with lexicon segmentation of its source titles), distinct keywords per day, and wall time.
  - It runs with `existingKeywords = []` and no AI.
  - Update the README discovery section with one paragraph and the flag.
- [ ] **Step 4: Run** `npx vitest run`, then `npm run eval-keywords -- 2026-10-28 2026-11-12` locally. PASS, and the two report files exist.
- [ ] **Step 5: Commit:** `feat: add model cache, pipeline flag and keyword evaluation report`

---

## After the plan (not tasks: user gates)

1. Show the user the two `eval-output/` reports. Tune `MIN_SCORE`, `MERGE_THRESHOLD` and the model in `config.ts` with them, and re-run the eval.
2. On approval: merge, then the user (or Claude via instructions) sets the repository variable `KEYWORD_PIPELINE=local` in GitHub → Settings → Variables. Verify the next run's tier log line and the shortlisted keywords in `candidate_topics`.
3. Follow-up project: re-run RSS keywords for 2026-11-06 → 2026-12-04 with the pipeline.
