import { describe, it, expect } from 'vitest';
import { buildLexicon } from '../../src/lib/keyword-quality/lexicon';
import { segment } from '../../src/lib/keyword-quality/segmenter';

const lx = buildLexicon(['nhà đầu tư', 'tăng trưởng', 'tài chính', 'lãi suất', 'giảm', 'ngân hàng', 'tiếp tục']);

describe('segment', () => {
  it('segments by longest dictionary match, never splitting a compound', () => {
    expect(segment('tăng trưởng tài chính', lx)[0].map((t) => t.text)).toEqual(['tăng trưởng', 'tài chính']);
  });
  it('keeps a mid-clause capitalized run as one entity token', () => {
    const toks = segment('Cổ phiếu Ngân Hàng Sacombank giảm', lx)[0];
    expect(toks.find((t) => t.isEntity)?.text).toBe('ngân hàng sacombank');
  });
  it('breaks clauses on | and sentence punctuation', () => {
    expect(segment('Giảm lãi suất | Tăng trưởng', lx)).toHaveLength(2);
  });
  it('keeps internal dots in tokens', () => {
    const toks = segment('quân a.p official', lx)[0].map((t) => t.text);
    expect(toks).toContain('a.p');
  });
  it('prefers a clause-initial lexicon word over an entity run starting inside it', () => {
    const toks = segment('Ngân Hàng Nhà Nước tăng lãi suất', lx)[0];
    expect(toks.map((t) => t.text)).toEqual(['ngân hàng', 'nhà nước', 'tăng', 'lãi suất']);
    expect(toks[1].isEntity).toBe(true);
    expect(toks[0].isEntity).toBe(false);
  });
  it('segments NFD-encoded text the same as NFC', () => {
    const t = 'Khách đến Ngày của Phở, lãi suất ngân hàng giảm';
    expect(segment(t.normalize('NFD'), lx)).toEqual(segment(t, lx));
  });
});
