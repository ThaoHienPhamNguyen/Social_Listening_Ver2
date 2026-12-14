import { describe, it, expect } from 'vitest';
import { isVietnameseTitle, cleanYouTubeTitle } from '../src/lib/youtube-title';

describe('isVietnameseTitle', () => {
  it('accepts a title written in Vietnamese with diacritics', () => {
    expect(isVietnameseTitle('Giá vàng hôm nay tăng mạnh')).toBe(true);
    expect(isVietnameseTitle('ĐỘ MIXI chơi game mới')).toBe(true);
  });

  // Real production noise, 2026-12-13.
  it('rejects English, other-language and undiacritized titles', () => {
    for (const title of [
      'GTA 6 without breaking any laws',
      'Meri Maa | Farmani Naaz',
      "Bunday mehrni hech qayerda ko'rmaysiz",
      'ben hen chieu - e la khong',
      '',
    ]) {
      expect(isVietnameseTitle(title)).toBe(false);
    }
  });
});

describe('cleanYouTubeTitle', () => {
  it('removes generic YouTube words and hashtags, leaving clause breaks', () => {
    const cleaned = cleanYouTubeTitle('MTP Supercar | Official Teaser Trailer #sontung #mtp');
    expect(cleaned.toLowerCase()).not.toMatch(/official|teaser|trailer|#/);
    expect(cleaned).toContain('MTP Supercar');
  });

  it('removes multi-word generic phrases and bracketed tags', () => {
    const cleaned = cleanYouTubeTitle('Tình Xa (Official Music Video) [Lyrics] - Nhạc Remix TikTok 4K');
    expect(cleaned.toLowerCase()).not.toMatch(/official|music video|lyrics|remix|tiktok|4k/);
    expect(cleaned).toContain('Tình Xa');
    expect(cleaned).toContain('Nhạc');
  });

  it('keeps ordinary words that merely contain a generic word', () => {
    expect(cleanYouTubeTitle('Livestream bóng đá trực tiếp')).toContain('Livestream');
  });
});
