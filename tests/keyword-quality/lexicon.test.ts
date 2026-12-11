import { describe, it, expect } from 'vitest';
import { buildLexicon, loadLexicon } from '../../src/lib/keyword-quality/lexicon';

describe('lexicon', () => {
  it('reports compound words and their max length', () => {
    const lx = buildLexicon(['nhà', 'nhà đầu tư', 'tăng trưởng']);
    expect(lx.has('nhà đầu tư')).toBe(true);
    expect(lx.has('nhà đầu')).toBe(false);
    expect(lx.maxWordSyllables).toBe(3);
  });
  it('normalizes case and Unicode form on build and lookup', () => {
    const lx = buildLexicon(['Tăng Trưởng'.normalize('NFD')]);
    expect(lx.has('tăng trưởng')).toBe(true);
    expect(lx.has('TĂNG TRƯỞNG'.normalize('NFD'))).toBe(true);
  });
  it('caps maxWordSyllables at MAX_WORD_SYLLABLES', () => {
    expect(buildLexicon(['a b c d e f']).maxWordSyllables).toBe(4);
  });
  it('loads the committed word list with real compounds', () => {
    const lx = loadLexicon();
    for (const w of ['nhà đầu tư', 'tăng trưởng', 'tài chính', 'lãi suất']) expect(lx.has(w)).toBe(true);
  });
  it('includes the project-authored news-compound supplement', () => {
    const lx = loadLexicon();
    for (const w of ['vinh danh', 'tạm giam', 'giá xăng', 'siêu bão', 'tiền điện tử', 'chuyển đổi số']) {
      expect(lx.has(w)).toBe(true);
    }
  });
});
