import { describe, it, expect } from 'vitest';
import { aggregateYouTubeKeywords } from '../src/lib/aggregate-youtube-keywords';

describe('aggregateYouTubeKeywords', () => {
  it('sums view counts per keyword across videos sharing that keyword/tag', () => {
    const result = aggregateYouTubeKeywords([
      { snippet: { title: 'Giá vàng hôm nay', tags: ['vàng'] }, statistics: { viewCount: '1000' } },
      { snippet: { title: 'Vàng tăng giá mạnh', tags: ['vàng'] }, statistics: { viewCount: '500' } },
    ]);

    const vang = result.find((r) => r.keyword === 'vàng');
    expect(vang).toBeDefined();
    expect(vang!.metric_value).toBe(1500);
  });

  it('does not double count a keyword that appears both in the title and in tags for the same video', () => {
    const result = aggregateYouTubeKeywords([
      { snippet: { title: 'Bitcoin tăng giá', tags: ['bitcoin'] }, statistics: { viewCount: '2000' } },
    ]);

    const bitcoin = result.find((r) => r.keyword === 'bitcoin');
    expect(bitcoin!.metric_value).toBe(2000);
  });

  it('leaves growth_rate null for every keyword', () => {
    const result = aggregateYouTubeKeywords([
      { snippet: { title: 'Chủ đề bất kỳ', tags: [] }, statistics: { viewCount: '10' } },
    ]);
    expect(result.every((r) => r.growth_rate === null)).toBe(true);
  });

  it('treats a missing viewCount as zero', () => {
    const result = aggregateYouTubeKeywords([
      { snippet: { title: 'Không có view count', tags: [] }, statistics: {} },
    ]);
    expect(result.every((r) => r.metric_value === 0)).toBe(true);
  });

  it('caps the result to the top 200 keywords by metric_value', () => {
    // 210 videos, each contributing a unique tag — aggregateYouTubeKeywords
    // would otherwise emit 210 distinct keywords.
    const videos = Array.from({ length: 210 }, (_, i) => ({
      snippet: { title: 'video', tags: [`tag${i}`] },
      statistics: { viewCount: '1' },
    }));
    const result = aggregateYouTubeKeywords(videos);
    expect(result.length).toBeLessThanOrEqual(200);
  });
});

describe('aggregateYouTubeKeywords with topicsPerVideo', () => {
  it('sums view counts per provided topic and ignores title and tags', () => {
    const result = aggregateYouTubeKeywords(
      [
        { snippet: { title: 'Giá vàng hôm nay', tags: ['rawtag'] }, statistics: { viewCount: '1000' } },
        { snippet: { title: 'Khác', tags: ['rawtag'] }, statistics: { viewCount: '500' } },
      ],
      [['giá vàng', 'giá vàng'], ['giá vàng', 'sjc']]
    );
    expect(result.find((r) => r.keyword === 'giá vàng')!.metric_value).toBe(1500);
    expect(result.find((r) => r.keyword === 'sjc')!.metric_value).toBe(500);
    expect(result.find((r) => r.keyword === 'rawtag')).toBeUndefined();
  });
});
