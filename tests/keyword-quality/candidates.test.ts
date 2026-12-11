import { describe, it, expect } from 'vitest';
import { buildLexicon } from '../../src/lib/keyword-quality/lexicon';
import { generateCandidates } from '../../src/lib/keyword-quality/candidates';

const lx = buildLexicon(['nhà đầu tư', 'tăng trưởng', 'tài chính', 'lãi suất', 'giảm', 'ngân hàng', 'tiếp tục']);

describe('generateCandidates', () => {
  it('never yields a candidate that crosses a word boundary', () => {
    const c = generateCandidates('Nhà đầu tư lo tăng trưởng tài chính chậm lại', lx);
    expect(c).toContain('nhà đầu tư');
    expect(c).toContain('tăng trưởng tài chính');
    expect(c).not.toContain('nhà đầu');
    expect(c).not.toContain('trưởng tài');
  });
  it('drops candidates starting or ending with a stop word, and generic phrases alone', () => {
    const lx2 = buildLexicon(['nhà đầu tư', 'tăng trưởng', 'tài chính', 'lãi suất', 'giảm', 'ngân hàng', 'tiếp tục', 'kinh doanh']);
    const c = generateCandidates('Ngân hàng tiếp tục kinh doanh lãi suất của khách', lx2);
    expect(c.some((p) => /^(của|và|là)\b|\b(của|và|là)$/.test(p))).toBe(false);
    expect(c).toContain('lãi suất');
    expect(c).not.toContain('kinh doanh');
  });
  it('does not treat an ALL-CAPS title as one entity', () => {
    const c = generateCandidates('3 PHẢI 6 ĐỪNG | QUÂN A.P OFFICIAL MV', lx);
    expect(c).not.toContain('3 phải 6 đừng quân a.p official mv');
    expect(c.length).toBeGreaterThan(0);
  });
  it('handles undiacritized and English text without crashing', () => {
    expect(generateCandidates('3 phai 6 dung official mv', lx).length).toBeGreaterThan(0);
    expect(generateCandidates('blox fruits sea 4 update', lx)).toContain('blox fruits');
  });
  it('returns [] for empty, emoji-only and punctuation-only text', () => {
    for (const t of ['', '   ', '🔥🔥🔥', '...!!!']) expect(generateCandidates(t, lx)).toEqual([]);
  });
  it('caps candidates per text', () => {
    const long = Array.from({ length: 400 }, (_, i) => `từ${i}`).join(' ');
    expect(generateCandidates(long, lx).length).toBeLessThanOrEqual(60);
  });
  it('keeps multi-syllable words whose edge syllable is a stop word', () => {
    const lx3 = buildLexicon(['kinh tế', 'chậm lại', 'ra mắt']);
    const c = generateCandidates('Kinh tế chậm lại khi iPhone ra mắt', lx3);
    expect(c).toContain('chậm lại');
    expect(c).toContain('ra mắt');
  });
});
