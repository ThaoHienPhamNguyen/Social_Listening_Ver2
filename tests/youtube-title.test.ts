import { describe, it, expect } from 'vitest';
import { isVietnameseTitle, cleanYouTubeTitle, isFormatOnlyKeyword } from '../src/lib/youtube-title';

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
  it('removes hashtags and turns brackets into clause breaks, keeping format words', () => {
    const cleaned = cleanYouTubeTitle('MTP Supercar | Official Teaser (Trailer) #sontung #mtp');
    expect(cleaned).not.toContain('#');
    expect(cleaned).not.toMatch(/[()]/);
    expect(cleaned).toContain('MTP Supercar');
    expect(cleaned).toContain('Official Teaser');
  });
});

// User decision 2026-12-14: format words are useful next to a name
// ("mtp supercar teaser") but meaningless on their own.
describe('isFormatOnlyKeyword', () => {
  it('flags keywords made only of video-format words', () => {
    for (const k of ['official mv', 'music video', 'mv', 'teaser trailer', 'official lyric video', 'm/v']) {
      expect(isFormatOnlyKeyword(k)).toBe(true);
    }
  });

  it('keeps keywords where a format word sits next to a real topic', () => {
    for (const k of ['mtp supercar teaser', 'godzilla x kong trailer', 'mv tình xa', 'nhạc remix']) {
      expect(isFormatOnlyKeyword(k)).toBe(false);
    }
  });
});
