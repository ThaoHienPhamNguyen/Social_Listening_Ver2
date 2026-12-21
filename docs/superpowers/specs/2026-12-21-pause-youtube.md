# Pause YouTube discovery (2026-12-21)

## Decision

YouTube is paused as a discovery source. The user confirmed it after a week of fixes (2026-12-14 → 12-15) that still left YouTube keywords wrong or meaningless: "hôn lễ để đi", "thẻ hủy hôn" tagged travel, "tăng vì sao vàng" tagged finance.

## Why filtering could not fix it

1. **The query does not measure trends.** Six seed searches ("chứng khoán", "tài chính", "showbiz", "âm nhạc", "du lịch", "tour du lịch"), 25 videos each from the last 2 days, ranked by view count. The most-viewed Vietnamese videos are skits, music and clickbait. News channels covering the sector have far fewer views and fall below them.
2. **Titles are clickbait, not headlines.** They have no subject–action–detail structure, so any phrase cut from them is a fragment.
3. **No repetition signal.** RSS works because many outlets write about the same event. A YouTube "keyword" usually comes from a single video.
4. **Ranking always favours it.** Videos change daily, so every YouTube keyword is "new" (growth 999) and gets shortlisted. View counts in the 100k–1M range then crowd out article counts.

RSS answers "what is the press writing about"; Google Trends answers "what are people searching for". YouTube seed search answers "which video has views", which is a different question.

## What changed

- `.github/workflows/discovery-ingestion.yml`: `YOUTUBE_API_KEY` is no longer passed to `npm run discover`. `run-discovery-ingest.ts` already skips the YouTube source when the key is missing. The code is unchanged.
- `dashboard/lib/candidate-topics-reader.ts`: `HIDDEN_SOURCES = ['youtube']` excludes YouTube rows from every dashboard query. Old rows stay in `candidate_topics` and nothing was deleted.

## How to restore

1. Uncomment `YOUTUBE_API_KEY` in the discover step of `discovery-ingestion.yml`. The `YOUTUBE_API_KEY` repo secret was left in place.
2. Remove `'youtube'` from `HIDDEN_SOURCES` in `dashboard/lib/candidate-topics-reader.ts`.

## If YouTube comes back

Do not restore keyword search ranked by views. Use a hand-reviewed list of reputable channels per sector (news, finance and travel channels) and read their recent uploads. Their titles read like headlines, and several channels covering one story gives the repetition signal RSS relies on.
