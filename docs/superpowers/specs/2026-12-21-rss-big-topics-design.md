# RSS big topics (on top of RSS stories)

Date: 2026-12-21. Builds on [2026-12-21-rss-stories-design.md](2026-12-21-rss-stories-design.md).
Runs whenever `RSS_TOPICS=stories`; there is no separate switch.

## Why

Stories group articles that report the same event. A subject covered from many
angles on one day (a blockbuster, an artist who died, a company) became many
small stories of 1–2 papers each, so it ranked low. Example: on 2026-12-16
eight articles from five papers covered "Avengers: Doomsday" (reviews, presale
record, Robert Downey Jr. praised, premiere) and the best story was 19th.

## Approaches considered

1. **Big topics only, no stories.** Rejected: news without a proper name
   ("giá vàng giảm mạnh", "lãi suất tăng") disappears, and names of places join
   unrelated news ("Trung Quốc" joined tourism, EU recycling and gold buying).
2. **A separate "big topics" section.** Rejected: two near-identical lists.
3. **Chosen (user, 2026-12-21): big topics and stories in one list.** A big topic
   replaces the stories it covers; everything else stays a story. Each article
   shows up once.

## How it works (`src/lib/stories/topics.ts`)

- **Names in a title** (`topicNames`): proper names of 2+ syllables from the
  existing name scanner, plus capitalized Latin words of 4+ letters that are not
  Vietnamese words (`avengers`, `vietjet`, `boeing`). Dropped:
  - places, countries and generic words (`topic-stoplist.ts`);
  - every name in a title that lists 4+ brand-like words (bank-rate round-ups).
    A line-up of singers is not a list in this sense.
- **A big topic** (`findTopics`): a name mentioned by ≥ 3 newspapers today
  (`TOPIC_MIN_PAPERS`) whose titles are about one thing: mean cosine of the
  titles to their centroid ≥ 0.85 (`TOPIC_COHERENCE`). Its baseline is the
  average number of papers that mentioned the name in each of the 7 prior days;
  growth uses the story formula.
- **Merging** (`absorbIntoTopics`): best topics first. A topic takes every story
  with at least half its articles mentioning the name. It is skipped when it
  adds no article to the single story it covers, or when ≥ 60 % of its articles
  went to an earlier topic. The row is named by the topic's most central
  headline (never a name another row uses), keeps the growth of its hottest
  story, and gets the majority category of its articles.
- Stored as an ordinary RSS row: `keyword` = headline, `metric_value` = number
  of articles, links to every article. The dashboard needs no change.

## Dry run (`npm run eval-stories`, 2026-12-16/17/18/21)

| Day | Before (stories only) | With big topics |
|---|---|---|
| 16 | Avengers best at #19 (2 papers) | Avengers #2 (5 papers, 6 articles); Hoài Lâm #1 (10 articles) |
| 18 | Hậu Hoàng split into several stories | Hậu Hoàng #3 (6 papers, 21 articles) |
| 21 | Avengers revenue story #1 | Avengers #4, as one row, keeping the revenue story's growth |

## Known limits

- Places and generic words rely on a hand list; a new generic word can slip in.
- A big topic's headline changes day to day, so its daily chart is short.
- The dashboard does not show the topic name ("Avengers") as a label; the
  stories table has no column for it. The topic page lists all its articles.
