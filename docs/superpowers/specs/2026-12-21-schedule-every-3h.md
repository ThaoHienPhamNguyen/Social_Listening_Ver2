# Schedule: RSS every 3 hours, Discovery right after it

Date: 2026-12-21. Decided with the user.

- **RSS ingestion** runs at minute 17 every 3 hours (`17 */3 * * *`, 8 runs a
  day: 07:17, 10:17 … 04:17 Vietnam time). Before: 3 runs a day, and GitHub
  often dropped some.
- **Discovery ingestion** runs when an RSS ingestion run completes
  (`workflow_run`, any result: a partly failed run still wrote articles), plus
  one fallback at 21:47 Vietnam time (`47 14 * * *`) for days GitHub drops RSS
  runs. Before, it had its own clock 1 hour after RSS; on 2026-12-21 a manual
  Discovery ran before a manual RSS run and missed the day's articles. Running
  RSS by hand now also runs Discovery.
- Both workflows queue instead of overlapping (`concurrency`,
  `cancel-in-progress: false`).

Cost: still free. The repo is public, so GitHub Actions minutes are not
billed; RSS feeds and Google Trends need no key; database size grows with new
articles (deduplicated by URL), not with the number of runs. A run is ~10 min
of RSS plus ~3–5 min of Discovery.

`candidate_topics.date` is the UTC day, so the 07:17 Vietnam-time run starts a
new date; the dashboard shows the latest date, so it switches to the new day's
topics from that run on.
