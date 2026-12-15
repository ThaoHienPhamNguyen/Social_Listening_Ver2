// Vietnamese has two tone-placement styles for the open syllables "oa", "oe"
// and "uy": old style marks the second vowel ("hoá", "khoẻ", "thuỷ"), new
// style the first ("hóa", "khỏe", "thủy"). The word list is mostly old style
// while news titles use new style, so "văn hóa" was not recognized as a word
// and split into "văn" + "hóa" (seen 2026-12-15: "màu văn hóa"). Everything is
// mapped to new style, the one the titles (and so the output keywords) use.
// "qu" is a consonant, so "quý" / "quỳ" keep their mark on the "y".
const OLD_STYLE = /(?<![qQ])([oO])([áàảãạÁÀẢÃẠéèẻẽẹÉÈẺẼẸ])(?!\p{L})|(?<![qQ])([uU])([ýỳỷỹỵÝỲỶỸỴ])(?!\p{L})/gu;
const TONE_MARKS = /[̣̀́̃̉]/u;

function moveTone(first: string, marked: string): string {
  const decomposed = marked.normalize('NFD');
  const tone = decomposed.match(TONE_MARKS)?.[0] ?? '';
  const base = decomposed.replace(TONE_MARKS, '').normalize('NFC');
  return (first + tone).normalize('NFC') + base;
}

export function normalizeToneMarks(text: string): string {
  return text
    .normalize('NFC')
    .replace(OLD_STYLE, (_m, o, oMarked, u, uMarked) => (o ? moveTone(o, oMarked) : moveTone(u, uMarked)));
}
