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

// Words that describe the video format, not its topic. Multi-word phrases
// first so "official music video" goes as one unit.
const GENERIC_PHRASES = [
  'official music video',
  'music video',
  'lyric video',
  'official mv',
  'official',
  'lyrics',
  'lyric',
  'm/v',
  'mv',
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
];

const GENERIC_PATTERN = new RegExp(
  // Whole words only (Unicode-aware boundaries), so "Livestream" survives.
  `(?<![\\p{L}\\p{N}])(?:${GENERIC_PHRASES.map((p) => p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`,
  'giu'
);

// Removed pieces become clause breaks ("|") so the segmenter never joins the
// words on either side of them into one candidate.
export function cleanYouTubeTitle(title: string): string {
  return title
    .replace(/#[\p{L}\p{N}_]+/gu, ' | ')
    .replace(/[()[\]]/g, ' | ')
    .replace(GENERIC_PATTERN, ' | ')
    .replace(/\s+/g, ' ')
    .trim();
}
