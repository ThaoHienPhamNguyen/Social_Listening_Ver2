// YouTube-specific title handling for keyword discovery (decided 2026-12-14
// after production keywords like "breaking any", "meri maa", "official mv").

// Letters that only occur in written Vietnamese (with diacritics). A title
// without any of them is English, another language, or undiacritized
// Vietnamese ("ben hen chieu") — none of which the Vietnamese lexicon can
// segment, so they only ever produced fragment keywords.
const VIETNAMESE_LETTER =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

export function isVietnameseTitle(title: string): boolean {
  return VIETNAMESE_LETTER.test(title.normalize('NFC'));
}

// Words that describe the video format, not its topic. Kept in titles (user
// decision 2026-12-14): next to a name they carry real signal ("mtp
// supercar teaser" = an upcoming launch). Only a keyword made of nothing but
// these words is dropped (isFormatOnlyKeyword).
const FORMAT_WORDS = new Set([
  'official',
  'music',
  'video',
  'lyric',
  'lyrics',
  'mv',
  'm/v',
  'audio',
  'teaser',
  'trailer',
  'remix',
  'tiktok',
  'shorts',
  'live',
  'full',
  'hd',
  '4k',
  'karaoke',
  'beat',
  'cover',
]);

export function isFormatOnlyKeyword(keyword: string): boolean {
  const words = keyword.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => FORMAT_WORDS.has(w));
}

// Hashtags are SEO noise; brackets become clause breaks ("|") so the
// segmenter never joins words across them into one candidate.
export function cleanYouTubeTitle(title: string): string {
  return title
    .replace(/#[\p{L}\p{N}_]+/gu, ' | ')
    .replace(/[()[\]]/g, ' | ')
    .replace(/\s+/g, ' ')
    .trim();
}
