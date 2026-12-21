import type { DiscoverySource } from '../discovery-source.js';
import type { ArticleRepository, RecentArticleTitle } from '../article-repository.js';
import type { CandidateTopicRepository } from '../candidate-topic-repository.js';
import type { TopicArticleDataRepository } from '../topic-article-data-repository.js';
import type { Category, RawCandidate, TopicArticleData } from '../../types.js';
import type { Embedder } from '../keyword-quality/embedder.js';
import { recentKeywordsWindow } from '../keyword-quality/recent-keywords.js';
import { BASELINE_DAYS } from './config.js';
import { buildStories } from './build-stories.js';
import { loadLexicon, type Lexicon } from '../keyword-quality/lexicon.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Splits articles into today [now−24h, now) and BASELINE_DAYS prior 24 h windows, newest first. */
export function splitWindows(
  articles: RecentArticleTitle[],
  now: Date
): { today: RecentArticleTitle[]; prior: RecentArticleTitle[][] } {
  const today: RecentArticleTitle[] = [];
  const prior: RecentArticleTitle[][] = Array.from({ length: BASELINE_DAYS }, () => []);
  for (const a of articles) {
    if (!a.created_at) continue;
    const age = now.getTime() - new Date(a.created_at).getTime();
    if (age < 0) continue;
    const k = Math.floor(age / DAY_MS);
    if (k === 0) today.push(a);
    else if (k <= BASELINE_DAYS) prior[k - 1].push(a);
  }
  return { today, prior };
}

/**
 * RSS discovery as stories (RSS_TOPICS=stories; design:
 * docs/superpowers/specs/2026-12-21-rss-stories-design.md): articles from at
 * least two newspapers about the same thing, named by their most central
 * headline and scored by the rise in newspapers over the prior 7 days.
 */
export class StoryTopicSource implements DiscoverySource {
  name = 'rss' as const;

  constructor(
    private repo: Pick<ArticleRepository, 'getTitlesBetween'>,
    private embedder: Embedder,
    private history: Pick<CandidateTopicRepository, 'getRecentKeywords'>,
    private articleLinkRepo?: Pick<TopicArticleDataRepository, 'upsertLinks'>,
    private now: () => Date = () => new Date(),
    // Big topics need the Vietnamese word list (src/lib/stories/topics.ts).
    private lexicon: () => Lexicon | undefined = loadLexicon
  ) {}

  async fetchCandidates(): Promise<RawCandidate[]> {
    const now = this.now();
    const articles = await this.repo.getTitlesBetween(new Date(now.getTime() - (BASELINE_DAYS + 1) * DAY_MS), now);
    const { today, prior } = splitWindows(articles, now);
    if (today.length === 0) return [];

    const { sinceDate, beforeDate } = recentKeywordsWindow(now);
    const storedNames = await this.history.getRecentKeywords('rss', sinceDate, beforeDate);
    const stories = await buildStories({
      today,
      priorWindows: prior,
      storedNames,
      embedder: this.embedder,
      lexicon: this.lexicon(),
    });
    console.log(
      `RSS stories: ${stories.length} stories (${stories.filter((s) => s.topic).length} big topics) from ${today.length} articles`
    );

    const date = now.toISOString().slice(0, 10);
    const seen = new Set<string>();
    const links: Partial<TopicArticleData>[] = [];
    for (const s of stories) {
      for (const m of s.members) {
        const key = `${s.name}\u0000${m.url}`;
        if (seen.has(key)) continue;
        seen.add(key);
        // fetched_at marks this run's links; rank-and-select keeps only the
        // latest run's stories (src/lib/stories/fresh-keywords.ts).
        links.push({
          keyword: s.name,
          source: 'rss',
          date,
          article_url: m.url,
          article_title: m.title,
          article_snippet: m.snippet,
          fetched_at: now.toISOString(),
        });
      }
    }
    if (this.articleLinkRepo && links.length > 0) {
      // Best-effort, same as RssTopicSource: missing links only cost the topic page its article list.
      try {
        const { error } = await this.articleLinkRepo.upsertLinks(links);
        if (error) console.error(`Failed to persist RSS story→article links: ${error}`);
      } catch (err) {
        console.error(`Failed to persist RSS story→article links: ${(err as Error).message}`);
      }
    }

    return stories.map((s) => ({
      keyword: s.name,
      metric_value: s.members.length,
      growth_rate: s.growth,
      knownCategories: s.categories as Category[],
      categoriesFinal: true,
    }));
  }
}
