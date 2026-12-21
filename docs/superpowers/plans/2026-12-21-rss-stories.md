# RSS Stories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Behind a switch, replace RSS keyword extraction with "stories" (articles from ≥2 newspapers about the same thing, named by their most central headline), ranked by rise in newspaper count vs the 7 prior days.

**Architecture:** A new `src/lib/stories/` module clusters the rolling-24h article titles with the existing e5 embedder and name anchors, computes each story's baseline from the 7 preceding 24h windows of articles, and returns `RawCandidate`s with a precomputed `growth_rate`. A new `StoryTopicSource` (source name `rss`) replaces `RssTopicSource` when `RSS_TOPICS=stories`. rank-and-select trusts the stored RSS `growth_rate` and ignores RSS rows not touched by the latest run.

**Tech Stack:** Node ≥22, TypeScript ESM via tsx, vitest, Supabase (PostgREST), `@xenova/transformers` via `TransformersEmbedder`.

**Spec:** `docs/superpowers/specs/2026-12-21-rss-stories-design.md`

## Global Constraints

- No paid AI calls anywhere in the story path (no OpenAI extractor, no classifier).
- No deletes of any `candidate_topics` / `topic_article_data` rows.
- Switch: `RSS_TOPICS=stories` (GitHub repo variable `vars.RSS_TOPICS`); anything else → current keyword path, byte-for-byte unchanged behaviour.
- Thresholds (starting values, one config file): `STORY_STRONG = 0.92`, `STORY_ANCHORED = 0.87`, `STORY_CONTINUE = 0.92`, `MIN_PAPERS = 2`, `BASELINE_DAYS = 7`, `STALE_MARGIN_MS = 15 * 60 * 1000`.
- Score: `growth_rate = (papersToday − baseline) / max(baseline, 1)`; RSS stories never get 999.
- `metric_value` = number of member articles (deduped); papers only drive the score.
- Google Trends and paused sources untouched.

## Review Focus

1. Two stories ending up with the same name in one run → one upsert batch with a repeated `(source, keyword, date)` makes Postgres reject the whole batch; names must be unique per run (Task 2 test `assigns distinct names`).
2. A malformed article URL → must not throw; publisher falls back to the raw URL string (Task 1 test `publisherOf falls back`).
3. A day with zero articles (or embedder failure) → source returns `[]` / throws into discovery-ingest's existing `fetch failed` path, never a partial write (Task 3 tests).
4. The same headline posted twice by one newspaper → counts as one article, and a story covered by only one newspaper is dropped (Task 1 test `dedupes same-paper titles`).
5. Stale same-day rows: an RSS row from an earlier run today must not be shortlisted, while Google Trends rows are unaffected by the stale filter (Task 5 tests).

---

### Task 1: Story clustering core

**Files:**
- Create: `src/lib/stories/config.ts`, `src/lib/stories/publisher.ts`, `src/lib/stories/cluster.ts`
- Test: `tests/stories/cluster.test.ts`

**Interfaces:**
- Produces:
  - `config.ts`: the constants listed in Global Constraints (exported, same names).
  - `publisherOf(url: string): string` — registrable domain without `www.` (last two labels: `vnexpress.net`, `tuoitre.vn`; `baochinhphu.vn`); on URL parse failure returns `url`.
  - `interface StoryArticle { title: string; url: string; categories: string[]; snippet: string }`
  - `interface Story { members: number[]; papers: number; centroid: Float32Array; label: string; categories: string[] }` (`members` index into the deduped article list returned alongside).
  - `dedupeArticles(articles: StoryArticle[]): StoryArticle[]` — trims titles, decodes HTML entities (`decodeHtmlEntities`), drops a repeat of (publisher, title).
  - `clusterStories(articles: StoryArticle[], vectors: Float32Array[], anchors: string[][]): Story[]` — union-find: link i–j when cosine ≥ `STORY_STRONG`, or cosine ≥ `STORY_ANCHORED` and they share an anchor. Keep components with ≥ `MIN_PAPERS` distinct publishers. `centroid` = normalized mean vector. `label` = member title with highest cosine to centroid. `categories` = majority of members' categories (all tied top counts kept; empty if no member has any). Sorted by papers desc, then members desc.

- [ ] **Step 1: Write failing tests** in `tests/stories/cluster.test.ts` using hand-made unit vectors (no embedder):
  - `publisherOf` → `publisherOf('https://www.vnexpress.net/a.html') === 'vnexpress.net'`; `publisherOf('not a url') === 'not a url'` (test name `publisherOf falls back`).
  - `dedupes same-paper titles`: two identical titles from `vnexpress.net` + `' Giá vàng &amp; USD '` → `dedupeArticles` returns 1 + decoded/trimmed `'Giá vàng & USD'`.
  - `links strongly similar titles from two papers`: 2 articles, cosine 0.95, different domains → 1 story, `papers 2`.
  - `drops a story from one paper only`: same pair, same domain → `[]`.
  - `needs an anchor between 0.87 and 0.92`: cosine 0.89 without shared anchor → `[]`; with `anchors = [['pomina'], ['pomina']]` → 1 story.
  - `labels with the member closest to the centroid` and `majority category` (3 members: 2 `tai_chinh`, 1 `du_lich` → `['tai_chinh']`; a 1–1 tie keeps both).
- [ ] **Step 2: Run** `npx vitest run tests/stories/cluster.test.ts` — expect FAIL (modules missing).
- [ ] **Step 3: Implement** the three files per Interfaces. Use `cosine` from `src/lib/keyword-quality/embedder.ts`.
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** `feat(stories): cluster articles into multi-paper stories`.

### Task 2: Baseline, score and name continuity

**Files:**
- Create: `src/lib/stories/score.ts`
- Test: `tests/stories/score.test.ts`

**Interfaces:**
- Consumes: `Story`, `StoryArticle`, `publisherOf`, config constants (Task 1).
- Produces:
  - `interface ArticleWindow { articles: StoryArticle[]; vectors: Float32Array[] }`
  - `baselinePapers(centroid: Float32Array, windows: ArticleWindow[]): number` — for each window: distinct publishers among articles with cosine(vector, centroid) ≥ `STORY_CONTINUE`; returns the average over `windows.length` (empty windows count 0; `0` when `windows` is empty).
  - `storyGrowth(papersToday: number, baseline: number): number` — `(papersToday − baseline) / Math.max(baseline, 1)`.
  - `assignNames(stories: Story[], storedNames: { name: string; vector: Float32Array }[]): string[]` — returns one name per story (same order). Greedy over all (story, storedName) pairs with cosine(centroid, vector) ≥ `STORY_CONTINUE`, highest first; each stored name used at most once, each story named at most once; unnamed stories keep `story.label`. If a resulting name repeats (two labels equal, or a label equals a name taken by another story), the later story falls back to its next member title not already used, in centroid-closeness order — so returned names are unique.

- [ ] **Step 1: Write failing tests:**
  - `baseline averages papers over windows, empty windows count zero`: 7 windows, window 1 has 2 matching articles from 2 publishers, window 2 has 3 matching from 2 publishers, rest empty → `4 / 7`.
  - `ignores non-matching articles in a window` (cosine 0.5 → not counted).
  - `storyGrowth`: `(5, 0) → 5`; `(3, 4.5) → (3 - 4.5) / 4.5`; `(2, 0.5) → 1.5`.
  - `reuses the closest stored name`: one story, stored names A (cos 0.95) and B (cos 0.93) → `['A']`.
  - `a stored name is used by one story only`: two stories both closest to A → one gets A, the other keeps its label.
  - `assigns distinct names`: two stories whose labels are the same string → returned names differ.
- [ ] **Step 2: Run** `npx vitest run tests/stories/score.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `score.ts` per Interfaces.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(stories): baseline from prior article windows, growth score, stable names`.

### Task 3: StoryTopicSource

**Files:**
- Modify: `src/lib/article-repository.ts` (add method), `tests/fakes/fake-article-repository.ts`
- Modify: `src/types.ts` (`RawCandidate`)
- Create: `src/lib/stories/build-stories.ts`, `src/lib/stories/story-topic-source.ts`
- Test: `tests/stories/story-topic-source.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2; `Embedder`; `buildAnchors` (`src/lib/keyword-quality/name-anchors.ts`); `TopicArticleDataRepository.upsertLinks`; `CandidateTopicRepository.getRecentKeywords`; `recentKeywordsWindow` (`src/lib/keyword-quality/recent-keywords.ts`).
- Produces:
  - `ArticleRepository.getTitlesBetween(start: Date, end: Date): Promise<RecentArticleTitle[]>` — `created_at` in `[start, end)`, ordered by `created_at`, paginated with `.range()` in pages of 1000 until a short page. Fake implements it over its stored articles (give fake articles a `created_at`).
  - `RawCandidate.categoriesFinal?: boolean` — when true, discovery-ingest uses `knownCategories` as-is (Task 4).
  - `interface ScoredStory { name: string; members: StoryArticle[]; papers: number; baseline: number; growth: number; categories: string[] }`
  - `buildStories(input: { today: StoryArticle[]; priorWindows: StoryArticle[][]; storedNames: string[]; embedder: Embedder }): Promise<ScoredStory[]>` — dedupe each set, embed every distinct title once (cache by title), cluster today, baseline from prior windows, names via `assignNames` using only stored names that are exact titles of an article in `today` or `priorWindows` (this excludes old fragment keywords without a cutover date), sorted by growth desc then members desc.
  - `class StoryTopicSource implements DiscoverySource` with `name = 'rss' as const`, constructor `(repo: Pick<ArticleRepository, 'getTitlesBetween'>, embedder: Embedder, history: Pick<CandidateTopicRepository, 'getRecentKeywords'>, articleLinkRepo?: Pick<TopicArticleDataRepository, 'upsertLinks'>, now: () => Date = () => new Date())`.
    - `fetchCandidates()`: one `getTitlesBetween(now − 8 days, now)`; split by `created_at` into today `[now − 24h, now)` and windows k = 1..7 `[now − (k+1)·24h, now − k·24h)` (needs `created_at` on `RecentArticleTitle` — add it to the select and the type). Stored names from `getRecentKeywords('rss', sinceDate, beforeDate)` with `{ sinceDate, beforeDate } = recentKeywordsWindow(now())`. Writes one link row per (name, member url) for today's date (dedupe on name+url), best-effort like `RssTopicSource`. Returns `{ keyword: name, metric_value: members.length, growth_rate: growth, knownCategories: categories, categoriesFinal: true }` per story. Zero articles today → `[]` without calling the embedder. Logs `RSS stories: N stories from M articles`.

- [ ] **Step 1: Write failing tests** (FakeEmbedder with fixed vectors, fake repos, fixed `now`):
  - `returns one candidate per multi-paper story with precomputed growth`: today has 3 papers on story X, prior window 1 has 1 paper on X → `growth_rate = (3 - 1/7) / 1`, `metric_value 3`, `categoriesFinal true`.
  - `reuses a stored name that is an article title`, and `ignores a stored fragment keyword` (stored `'máy bay đặc biệt vượt'` is no article title → not used).
  - `writes topic_article_data links for every member` (dedupe name+url).
  - `returns [] and does not embed when there are no articles today`.
  - `propagates embedder failure` (rejects → `fetchCandidates` rejects).
- [ ] **Step 2: Run** `npx vitest run tests/stories` — expect FAIL.
- [ ] **Step 3: Implement** repository method, type fields, `build-stories.ts`, `story-topic-source.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/stories tests/fake-article-repository.test.ts` — expect PASS.
- [ ] **Step 5: Commit** `feat(stories): StoryTopicSource for RSS`.

### Task 4: Wire into discovery-ingest behind the switch

**Files:**
- Modify: `src/discovery-ingest.ts`, `src/run-discovery-ingest.ts`, `.github/workflows/discovery-ingestion.yml`
- Create: `src/lib/stories/switch.ts`
- Test: `tests/discovery-ingest.test.ts`, `tests/discovery-workflow.test.ts`

**Interfaces:**
- Produces: `isStoriesEnabled(env: NodeJS.ProcessEnv = process.env): boolean` → `env.RSS_TOPICS === 'stories'`.

- [ ] **Step 1: Write failing tests:**
  - discovery-ingest: `uses knownCategories as-is when categoriesFinal`: candidate keyword `'Tour du lịch giá rẻ...'` with `knownCategories: ['tai_chinh'], categoriesFinal: true` → row `category_hint` is `['tai_chinh']` (no `du_lich` from substring match) and the fake classifier is not called for it; an empty-categories `categoriesFinal` candidate is not sent to the classifier either.
  - discovery-ingest: `writes the source-supplied growth_rate for story rows` (existing growth_rate branch; assert the upserted row has it).
  - workflow: `passes RSS_TOPICS from repo variables to discover and rank jobs` — both steps' env contain `RSS_TOPICS: ${{ vars.RSS_TOPICS }}`.
- [ ] **Step 2: Run** `npx vitest run tests/discovery-ingest.test.ts tests/discovery-workflow.test.ts` — expect FAIL.
- [ ] **Step 3: Implement:** skip `matchCategories` and the classifier for `categoriesFinal` candidates; in `run-discovery-ingest.ts`, when `isStoriesEnabled()` push `new StoryTopicSource(articleRepo, new TransformersEmbedder(), candidateRepo, topicArticleDataRepo)` instead of `RssTopicSource` (keep the `RssTopicSource` construction exactly as is otherwise); log `RSS topics: stories` / `RSS topics: keywords`. Add the env line to the `npm run discover` and `npm run rank` steps.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — expect all PASS.
- [ ] **Step 5: Commit** `feat(stories): RSS_TOPICS=stories switch in discovery-ingest`.

### Task 5: rank-and-select for story rows

**Files:**
- Modify: `src/rank-and-select.ts`, `src/run-rank-and-select.ts`
- Test: `tests/rank-and-select.test.ts`

**Interfaces:**
- Produces: `RankOptions.precomputedGrowthSources?: string[]` (default `[]`). `run-rank-and-select.ts` passes `['rss']` when `isStoriesEnabled()`.

- [ ] **Step 1: Write failing tests** (fake repo rows carry `updated_at`):
  - `keeps the stored growth_rate for precomputed sources`: rss row growth 2.5 → `updateGrowthRate` not called for it, ranked by 2.5; google_trends row still recomputed.
  - `skips stale rows of precomputed sources`: rss rows at `updated_at` T and T − 20 min, today → only the T row can be shortlisted; a google_trends row with an old `updated_at` is still eligible.
  - `breaks growth ties by metric_value` for precomputed sources (two rss rows growth 2.0, metric 5 vs 2 with topPerSource 1 → the 5).
  - `default options keep current behaviour` (existing tests unchanged and passing).
- [ ] **Step 2: Run** `npx vitest run tests/rank-and-select.test.ts` — expect FAIL.
- [ ] **Step 3: Implement:** before the growth loop, for each precomputed source drop today's rows with `updated_at` < (max `updated_at` of that source today − `STALE_MARGIN_MS`); for remaining precomputed rows skip `getRecentMetrics`/`updateGrowthRate` and use stored `growth_rate ?? 0`. Sort comparator for precomputed sources: growth desc, then `metric_value` desc. Code comment: the `BEFORE UPDATE` row trigger from migration 0003 fires on every `ON CONFLICT DO UPDATE`, including ones with unchanged values, so every row the latest run wrote has a fresh `updated_at` (re-checked on the first live run).
- [ ] **Step 4: Run** `npm test && npm run typecheck` — expect PASS.
- [ ] **Step 5: Commit** `feat(stories): rank precomputed RSS story growth, ignore stale rows`.

### Task 6: Dry-run eval

**Files:**
- Create: `src/eval-stories.ts`
- Modify: `package.json` (`"eval-stories": "tsx src/eval-stories.ts"`)

**Interfaces:**
- Consumes: `buildStories`, `getTitlesBetween`, `getRecentKeywords`.

- [ ] **Step 1: Implement** `npm run eval-stories -- <YYYY-MM-DD> [more dates]`: for each date, `now = <date>T23:59:59Z + 1s`, same split as `StoryTopicSource`, stored names from the DB (read-only), call `buildStories`, write `eval-output/stories-<date>.md`: header (articles today, stories, wall time) and a table `# | growth | papers | baseline | articles | category | name`, each followed by up to 4 member titles. No DB writes (only `select`s).
- [ ] **Step 2: Run** `set -a && . ./.env && set +a && npm run eval-stories -- 2026-12-18 2026-12-19 2026-12-20` — expect three files; spot-check that the top 5 per day are single real stories and the daily gold column is not at the top.
- [ ] **Step 3: Commit** `feat(stories): eval-stories dry run`.

### Task 7: Dashboard + docs

**Files:**
- Modify: `dashboard/lib/keyword-headlines.ts`, `dashboard/tests/keyword-headlines.test.ts`, `dashboard/app/help/page.tsx`
- Modify: `docs/superpowers/specs/2026-12-21-rss-stories-design.md` (thresholds actually used, eval findings)

- [ ] **Step 1: Write failing test** `keeps a story name that is one of its own titles`: keyword `'Pomina bị chủ nợ nộp đơn yêu cầu mở thủ tục phá sản'` with titles `[that title, 'Bị Thép Nam Sơn nộp đơn…, Pomina đang làm ăn ra sao?']` → headline equals the keyword.
- [ ] **Step 2: Run** `cd dashboard && npx vitest run tests/keyword-headlines.test.ts` — expect FAIL.
- [ ] **Step 3: Implement:** in `getKeywordHeadlines`, if a keyword equals (trimmed, case-insensitive) one of its linked titles, map it to itself. Help page: RSS items described as "câu chuyện: nhiều báo cùng đưa tin, xếp theo mức tăng số báo so với 7 ngày trước"; remove YouTube from the source lists.
- [ ] **Step 4: Run** `cd dashboard && npx vitest run && npx tsc --noEmit` — expect PASS.
- [ ] **Step 5: Commit** `feat(dashboard): story names shown as-is; help text for RSS stories`.

## After the plan

Show the user the eval files (Task 6). Only after their approval: they set the repo variable `RSS_TOPICS=stories` (GitHub → Settings → Secrets and variables → Actions → Variables), run Discovery once, and the first live run is checked (stories written, shortlist sane, no stale rows shortlisted). Turning off = delete the variable.
