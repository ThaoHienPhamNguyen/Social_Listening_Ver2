import type { DiscoverySource } from './discovery-source';
import type { Category, RawCandidate } from '../types';
import { aggregateYouTubeKeywords, type YouTubeVideoItem } from './aggregate-youtube-keywords';
import { capCandidates } from './cap-candidates';
import { youtubeSeedKeywords } from '../../config/categories.config';
import type { YouTubeSearchClient } from './youtube-search-client';
import type { KeywordPipeline } from './keyword-quality/pipeline';
import { cleanYouTubeTitle, isFormatOnlyKeyword, isVietnameseTitle } from './youtube-title';
import { matchCategories } from './match-categories';

const MAX_MERGED_CANDIDATES = 200;

// YouTube discovery is seed-search only. The generic "mostPopular in VN"
// chart was dropped on 2026-12-14: it was mostly foreign music, games and
// kids' content unrelated to the tracked sectors, and produced most of the
// meaningless YouTube keywords. Videos whose title isn't Vietnamese are
// dropped too (see youtube-title.ts).
export class YouTubeTrendingSource implements DiscoverySource {
  name = 'youtube' as const;

  constructor(
    private searchClient: YouTubeSearchClient,
    private pipeline?: Pick<KeywordPipeline, 'run'>
  ) {}

  async fetchCandidates(): Promise<RawCandidate[]> {
    const groups = await this.fetchSeedGroups();
    if (this.pipeline) return this.aggregateViaPipeline(this.pipeline, groups);

    const seeded: RawCandidate[] = [];
    for (const group of groups) {
      for (const candidate of aggregateYouTubeKeywords(group.videos)) {
        seeded.push({ ...candidate, knownCategories: [group.category] });
      }
    }
    return mergeCandidates([], seeded);
  }

  // Run the pipeline once over all videos, then slice the topics back per
  // group so each group keeps its own 200-cap and its category. Only the
  // cleaned title goes in: tags are SEO keyword lists and were a main
  // source of noise.
  private async aggregateViaPipeline(
    pipeline: Pick<KeywordPipeline, 'run'>,
    groups: SeedGroup[]
  ): Promise<RawCandidate[]> {
    const allVideos = groups.flatMap((g) => g.videos);
    const texts = allVideos.map((v) => cleanYouTubeTitle(v.snippet?.title ?? ''));
    const { topicsPerText, tier } = await pipeline.run('youtube', texts);
    console.log(`YouTube keyword pipeline tier: ${tier}`);

    let offset = 0;
    const seeded: RawCandidate[] = [];
    for (const group of groups) {
      const topics = topicsPerText
        .slice(offset, offset + group.videos.length)
        .map((t) => t.filter((k) => !isFormatOnlyKeyword(k)));
      offset += group.videos.length;
      for (const candidate of aggregateYouTubeKeywords(group.videos, topics)) {
        seeded.push({ ...candidate, knownCategories: [group.category] });
      }
    }
    return mergeCandidates([], seeded);
  }

  // Each seed keyword is its own network call and isolated from the others:
  // one seed timing out or erroring (quota, transient network failure) must
  // not discard the other seeds' results.
  private async fetchSeedGroups(): Promise<SeedGroup[]> {
    const groups: SeedGroup[] = [];
    for (const [category, seeds] of Object.entries(youtubeSeedKeywords) as [Category, string[]][]) {
      for (const seed of seeds) {
        let items: YouTubeVideoItem[];
        try {
          items = await this.searchClient.searchByKeyword(seed);
        } catch (err) {
          console.error(`YouTube seed search failed for "${seed}" (${category}): ${(err as Error).message}`);
          continue;
        }
        const videos = items.filter(
          (v) => isVietnameseTitle(v.snippet?.title ?? '') && matchesCategory(v, category)
        );
        groups.push({ category, videos });
      }
    }
    return groups;
  }
}

// A seed search ranked by view count also returns viral videos that only
// touch the seed through a hashtag or tag (2026-12-14: "du lịch" returned
// skits like "bạn thân khác giới"). Keep a video for a category only if its
// own title or description uses one of that category's keywords; hashtags
// are stripped first so "#dulich #xuhuong" doesn't count.
function matchesCategory(video: YouTubeVideoItem, category: Category): boolean {
  const title = video.snippet?.title ?? '';
  const description = (video.snippet?.description ?? '').replace(/#[\p{L}\p{N}_]+/gu, ' ');
  return matchCategories(`${title}\n${description}`).includes(category);
}

interface SeedGroup {
  category: Category;
  videos: YouTubeVideoItem[];
}

// Exported for its own unit tests. Merges two RawCandidate lists, summing
// metric_value and unioning knownCategories when the same keyword appears
// in both, then re-applies the 200-keyword cap since each input list was
// already capped independently before merging.
export function mergeCandidates(a: RawCandidate[], b: RawCandidate[]): RawCandidate[] {
  const byKeyword = new Map<string, RawCandidate>();
  for (const candidate of [...a, ...b]) {
    const existing = byKeyword.get(candidate.keyword);
    if (!existing) {
      byKeyword.set(candidate.keyword, { ...candidate, knownCategories: candidate.knownCategories ?? [] });
      continue;
    }
    existing.metric_value += candidate.metric_value;
    existing.knownCategories = Array.from(
      new Set([...(existing.knownCategories ?? []), ...(candidate.knownCategories ?? [])])
    );
  }
  return capCandidates(Array.from(byKeyword.values()), MAX_MERGED_CANDIDATES);
}
