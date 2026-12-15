import { describe, it, expect } from 'vitest';
import { normalizeToneMarks } from '../../src/lib/keyword-quality/tone-marks';

describe('normalizeToneMarks', () => {
  it('moves old-style tone marks on open oa/oe/uy to the first vowel', () => {
    expect(normalizeToneMarks('văn hoá, Hoà bình, khoẻ, thuỷ điện, HOÁ')).toBe('văn hóa, Hòa bình, khỏe, thủy điện, HÓA');
  });
  it('leaves qu-syllables, closed syllables and new-style text unchanged', () => {
    for (const w of ['quý', 'quỳ', 'hoàn thành', 'ngoái', 'khuya', 'văn hóa']) expect(normalizeToneMarks(w)).toBe(w);
  });
});
