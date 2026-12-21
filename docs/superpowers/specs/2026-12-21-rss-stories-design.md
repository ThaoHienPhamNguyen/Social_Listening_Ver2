# RSS stories instead of RSS keywords — design

Date: 2026-12-21. Status: draft for approval.

## Why

RSS "keywords" are phrases cut out of headlines by dictionary + rules
(`src/lib/keyword-quality/`). Two failure modes keep coming back however many
rules are added (Dec 11–21, many rounds of fixes):

- cut too short → fragments nobody understands ("máy bay đặc biệt vượt",
  "tùng dương hát bắc bling tiết lộ người");
- too generic → one keyword merges unrelated news ("tranh" = a painter's
  exhibition + a museum letting people work out; "vì sao vé concert" = Tết
  flight tickets + an EDM concert), which also gives it every category, so it
  shows in all three sector columns.

Without a paid LLM, phrase cutting can't understand Vietnamese well enough.
The user's call (2026-12-21): stop cutting phrases. The unit becomes a
**story**: the set of articles from different newspapers reporting the same
thing, shown by its most representative headline — always a full sentence an
editor wrote. "Tôi không ngại nó là 1 câu dài."

## Goals

- Every RSS item on the dashboard is a readable full headline.
- Every item is one real story; its articles are about the same thing.
- "Hot" means **rising compared with the previous days** (user's choice,
  2026-12-21): daily recurring columns ("Giá vàng hôm nay", "Lãi suất ngân
  hàng X ngày dd/mm") only rank high when more papers than usual cover them.
- Show the user results on real data before anything reaches the dashboard.

## Non-goals

- No paid AI. OpenAI returns 404 and has no budget.
- Google Trends is unchanged (its terms are real searches and read fine).
- No dashboard redesign; existing pages show stories through the existing
  `candidate_topics` rows.
- No backfill of old days. Rows before the switch stay as they are.
- YouTube, Threads, Facebook stay paused; `KeywordPipeline` stays in the code
  for them.

## Anti-goals (would be a failure even if it "works")

- Merging different news into one story (the exact bug being fixed).
- Another round of per-word rule patches.
- Switching production before the user has seen dry-run output.

## Approaches considered

1. **Replace RSS keywords with stories in `candidate_topics` (chosen).**
   `keyword` = representative headline, `metric_value` = number of distinct
   newspapers. A story that continues from an earlier day keeps its earlier
   name, so history lookups by keyword keep working. Every dashboard page
   picks it up without UI work.
2. Run stories in parallel: new `stories` table + new dashboard section, keep
   keywords. Easier A/B comparison, but about twice the work and two
   near-identical sections on the dashboard. Rejected by the user.
3. LLM clustering/labelling. Rejected: no working AI budget.

## Evidence (spike, 2026-12-21)

Throwaway script over 2,793 real articles 12-14 → 12-20 (read-only). Per day:
e5 embeddings of titles (`TransformersEmbedder`), union-find linking two
titles when cosine ≥ 0.92, or ≥ 0.87 and they share a proper-name anchor
(`buildAnchors`); stories need ≥ 2 distinct newspapers (URL domain). Rise =
papers today − average papers over the 7 prior days (days without a match
count as 0); prior-day match = centroid cosine ≥ 0.92. Result: 18–33 stories
per day; top of 12-20: The Face Vietnam (5 papers), Festival Hoa Đà Lạt (4),
Pomina bankruptcy filing (3), Saigontourist clarification (3); the daily gold
column fell to the bottom (3 papers vs baseline 4.5). 12-18: Vietravel
Airlines renamed, Japan raises rates to 1.5%, Hậu Hoàng died, SBV proposes a
400m consumer-loan cap. Looser thresholds (0.90/0.85) produced mixed groups
("Những hành trình đáng nhớ năm 2026" medley), so the stricter pair is the
starting point. Known misses: one story occasionally split in two (Hậu Hoàng
on 12-18); syndicated PR (an ESG award) gets in.

## Design

### Pipeline (discovery-ingest, RSS source)

Input as today: `getRecentTitles(LOOKBACK_DAYS = 1)` (rolling 24 h), each
with title, url, categories, snippet.

1. **Prepare.** Decode HTML entities, trim. Drop exact duplicate titles from
   the same newspaper. Newspaper = registrable domain of the URL
   (`vnexpress.net`, `tuoitre.vn`, …).
2. **Cluster** (new module, e.g. `src/lib/stories/`). Embed titles with the
   existing `TransformersEmbedder`. Link i–j when cosine ≥ `STORY_STRONG`
   (0.92), or cosine ≥ `STORY_ANCHORED` (0.87) and they share a name anchor
   from `buildAnchors`. Connected components are candidate stories. Keep those
   with ≥ `MIN_PAPERS` (2) distinct newspapers. Thresholds live in one config
   file with a comment pointing at the eval that tuned them.
3. **Label.** The member title closest to the story centroid.
4. **Continuity.** Load this source's stored story names for
   [today − 7 days, tomorrow) — including today, so the 3 runs/day don't fork
   one story into several same-day rows. Embed them; if a stored name's
   cosine to today's story centroid is ≥ `STORY_CONTINUE` (0.92 in the spike,
   which matched centroid to centroid; label-to-centroid may need a slightly
   lower value — tune with the eval), the story reuses that name (best match
   wins; a stored name is used by at most one story per run). Only names
   written by the story pipeline count: ignore history before the cutover
   date (config constant), so old fragment keywords never become story names.
5. **Category.** Majority of member articles' `categories`; ties keep all
   tied ones. RSS stories skip the keyword substring match
   (`matchCategories`) that other sources get in `discovery-ingest.ts`, since
   a headline mentioning "du lịch" in passing must not add a category.
   Stories with no category stay uncategorized: they do not go to the
   OpenAI classifier (it 404s, and a headline needs no keyword guessing).
   *(Builder-check answer, my call.)*
6. **Baseline from articles, not stored rows** *(builder-check answer, my
   call)*. "Today" is the rolling 24 h window the run already reads. The
   baseline windows are the 7 preceding 24 h windows (now−48h…now−24h, …,
   now−8d…now−7d), read from `articles`. For each story and each window,
   papers = distinct newspapers among that window's articles whose title
   cosine to the story centroid is ≥ `STORY_CONTINUE`. Baseline = average
   over the 7 windows (empty windows count as 0). This is what the spike
   did; it works from day one (no 7-day warm-up with baseline 0), makes the
   eval a real approval gate on any past date, never double-counts the
   overlapping 3-runs/day windows, and is immune to stale rows. Cost: about
   3k extra titles to embed per run, the same order as the spike (minutes on
   the Actions runner); cache embeddings within the run.
7. **Score.** `growth_rate = (papers_today − baseline) / max(baseline, 1)`.
   With a small baseline this is the plain rise in papers (new 5-paper story
   → 5.0, shown as +500%); with a recurring column it is relative (gold
   column 3 vs 4.5 → −33%). The RSS source writes this value itself.
   *(Builder-check answer, my call: one number used for both the shortlist
   and the dashboard sort, so the eval order, shortlist and dashboard all
   agree. RSS stories never get the 999 / "Mới" sentinel.)*
8. **Write.** One `candidate_topics` row per story: `keyword` = name,
   `metric_value` = number of member **articles** (same unit as the old RSS
   rows, so share-of-voice, KPI sums and history charts keep their meaning
   across the cutover; papers drive only the score), `growth_rate` from step
   7, `category_hint` from step 5. `topic_article_data` rows link the name to
   every member article (same dedupe rules as today).
9. **No deletes** *(user decision 2026-12-21, after weighing the risk)*.
   Rows from an earlier run today that this run did not rewrite (a story
   that split, merged or dropped below 2 papers; the morning's fragment
   keywords on cutover day) stay in the database untouched. They are kept
   off the dashboard by ranking instead: see "stale rows" below. No schema
   migration.

### Ranking (rank-and-select)

- For `source = 'rss'`, rank-and-select uses the stored `growth_rate`
  instead of recomputing it from keyword history (the RSS source already
  computed it from articles). discovery-ingest's same-day "preserve
  growth_rate" rule must not apply to RSS story rows.
- Shortlist by `growth_rate` (ties: more articles first), same top-N per
  source and per category as now. Other sources unchanged.
- **Stale rows.** For RSS, only today's stories written by the latest RSS
  run are eligible. Every story link the run writes to `topic_article_data`
  carries the run's time in `fetched_at`; rank-and-select keeps the keywords
  whose links are within 15 min of the newest link today
  (`src/lib/stories/fresh-keywords.ts`). Older rows are left unshortlisted,
  and the dashboard's trending lists and pills only show shortlisted rows.
  *(Changed after the final review: `candidate_topics.updated_at` cannot be
  used, because rank-and-select's own shortlist updates bump it, so after a
  run that wrote nothing, an earlier-shortlisted fragment row looked fresh.)*

### Dashboard

- Stories arrive as ordinary RSS rows; trending lists, pills, topic pages
  work unchanged, and their sort by `growth_rate` matches the shortlist
  order because the score is stored there.
- The headline lookup added today (`dashboard/lib/keyword-headlines.ts`)
  stays for old fragment rows still inside the 7-day pill window, but must
  not replace a story name with a different title: if the keyword equals one
  of its own linked article titles (case-insensitive, trimmed), show the
  keyword.
- Help page: describe RSS topics as stories ("số báo cùng đưa tin") and drop
  the YouTube mentions (paused).

### Switch and rollout

- Env flag `RSS_TOPICS=stories` in `discovery-ingestion.yml`; without it the
  current keyword path runs. Default off until the user approves dry-run
  output.
- `npm run eval-stories -- <date>`: dry run for a date using articles only
  (the same baseline path as production), writes `eval-output/stories-<date>.md` (ranked stories with
  member titles, papers, baseline, category). Nothing written to the DB.
- Order: build + tests → eval on several recent days → user reviews → turn
  the flag on → check the first live run.

## Risk controls (user asked, 2026-12-21)

- Nothing changes on the dashboard until the user has reviewed eval output
  on several real days and approved.
- `RSS_TOPICS=stories` switch: removing it returns to the keyword path on
  the next run. **Rollback note:** story rows already written that UTC day
  stay, and the keyword path ranks them by keyword history (new names →
  "Mới"), so the dashboard can show stories mixed with keywords until the
  next UTC day (07:00 Vietnam time). Turning the switch off takes full
  effect the following day.
- No data is deleted.
- Google Trends and the paused sources are untouched.

## Known limits (tell the user, don't patch with word rules)

- A story occasionally splits in two (different wording, no shared name).
- Syndicated PR articles across several papers can rank.
- Volume can't tell "giá vàng giảm mạnh" from the routine gold column unless
  more papers than usual write about it; the label shows whichever headline
  is most central that day.
- Weekends have fewer articles (297 on Sat 12-20 vs ~440 weekdays), so fewer
  stories.

## Implementation result (2026-12-21)

- Thresholds kept at the spike values: `STORY_STRONG 0.92`, `STORY_ANCHORED
  0.87`, `STORY_CONTINUE 0.92` (`src/lib/stories/config.ts`).
- `npm run eval-stories` on 12-16..12-20: 18–30 stories/day, ~30 s per day
  locally. Tops: Hoài Lâm divorce (12-16), deputy PM on exit bans (12-17),
  Vietravel Airlines renamed / Japan rate hike (12-18), MB raises $1.875bn
  (12-19), The Face Vietnam (12-20). Daily gold columns rank 25th–30th
  (6 papers vs baseline ~3.5–5.9 → growth 0.0–0.7).
- Name continuity could not be shown in the eval: no story names are
  stored yet (old fragment keywords are correctly ignored), so the same
  story can carry a different name on consecutive eval days. It starts
  working once the switch is on.

## Left to the builder

Module layout, exact config names, test design, how history embeddings are
cached within a run, eval output formatting, and the final continuity
threshold (tuned on the eval).
