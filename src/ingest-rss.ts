import type { RssSource, Article } from './types';
import type { ArticleRepository } from './lib/article-repository';
import type { FeedFetcher } from './lib/rss-fetcher';
import { categorize } from './lib/categorize';
import { decodeHtmlEntities } from './lib/decode-html-entities';

export interface IngestDeps {
  fetcher: FeedFetcher;
  repo: ArticleRepository;
}

export interface IngestResult {
  sourceId: string;
  fetched: number;
  upserted: number;
  errors: string[];
}

export async function ingestSource(source: RssSource, deps: IngestDeps): Promise<IngestResult> {
  const result: IngestResult = { sourceId: source.id, fetched: 0, upserted: 0, errors: [] };

  let feed;
  try {
    feed = await deps.fetcher.parseURL(source.url);
  } catch (err) {
    result.errors.push(`fetch failed: ${(err as Error).message}`);
    return result;
  }

  const items = feed.items ?? [];
  result.fetched = items.length;

  const articles: Partial<Article>[] = [];
  for (const item of items) {
    if (!item.link || !item.title || !/^https?:\/\//i.test(item.link)) continue;

    // Some publisher feeds (e.g. Thanh Niên) encode Vietnamese diacritics as
    // named HTML entities (&ecirc;, &ocirc;...) that aren't valid XML
    // entities, so rss-parser's XML parser leaves them un-resolved.
    const title = decodeHtmlEntities(item.title);
    const snippet = decodeHtmlEntities(item.contentSnippet ?? item.content ?? '');
    const categories = categorize(source.defaultCategory, `${title} ${snippet}`);

    const article: Partial<Article> = {
      url: item.link,
      title,
      published_at: item.isoDate ?? new Date().toISOString(),
      source_id: source.id,
      categories,
      snippet,
      full_content: null,
      content_fetch_status: 'pending',
      fetch_attempts: 0,
    };
    articles.push(article);
  }

  // One write per feed instead of one per article: per-article writes made
  // `npm run ingest` take ~18 min (2026-12-14, ~1,000+ serial round trips).
  // A batch fails as a whole, so on error fall back to per-article writes to
  // keep the good rows and report exactly which ones failed.
  const { error: batchError } = await deps.repo.upsertArticles(articles);
  if (!batchError) {
    result.upserted = articles.length;
    return result;
  }

  for (const article of articles) {
    const { error } = await deps.repo.upsertArticle(article);
    if (error) {
      result.errors.push(`upsert failed for ${article.url}: ${error}`);
    } else {
      result.upserted += 1;
    }
  }

  return result;
}

export async function ingestAllSources(sources: RssSource[], deps: IngestDeps): Promise<IngestResult[]> {
  const results: IngestResult[] = [];
  for (const source of sources) {
    results.push(await ingestSource(source, deps));
  }
  return results;
}
