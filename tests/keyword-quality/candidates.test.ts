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
  // Real production case (2026-12-11, YouTube): a Title Case tag became one
  // 15-word "entity" keyword.
  it('does not treat a Title Case clause as one entity', () => {
    const c = generateCandidates(
      'LK Bolero | Tuyệt Phẩm Bolero Siêu Ngọt Ngào Làm Cả Xóm Phê Nhạc Vàng Trữ Tình Mới Đét 2026 Cực Êm Tai',
      lx
    );
    expect(c.every((p) => p.split(' ').length <= 6)).toBe(true);
    expect(c.length).toBeGreaterThan(0);
  });
  // Production 2026-12-13: a bare "2026" was shortlisted for both RSS and YouTube.
  it('never emits a bare number or date on its own', () => {
    const c = generateCandidates('Giá vàng 2026 tăng 7,3% từ 10/12', lx);
    for (const bare of ['2026', '7,3%', '10/12']) expect(c).not.toContain(bare);
    expect(c).toContain('giá vàng');
  });
  it('still detects a capitalized name inside a sentence-case clause', () => {
    expect(generateCandidates('Cổ phiếu Ngân Hàng Sacombank giảm mạnh hôm nay', lx)).toContain('ngân hàng sacombank');
    // ~60% capitalized because Vietnamese names are multi-syllable, but still sentence case.
    expect(generateCandidates('Thủ tướng Phạm Minh Chính làm việc tại Hà Nội', lx)).toContain('phạm minh chính');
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
  describe('clause-tail filter', () => {
    const lx4 = buildLexicon(['ngân hàng', 'giá vàng', 'lợi nhuận', 'khai mạc', 'quần thể', 'giảm', 'giá']);
    it('rejects a candidate with an interior clause word', () => {
      expect(generateCandidates('Quần thể Tràng An được vinh danh', lx4)).not.toContain('tràng an được vinh');
      expect(generateCandidates('Giá iPhone giảm còn 139 triệu', lx4)).not.toContain('giảm còn 139');
    });
    it('rejects a candidate ending in a clause word', () => {
      const c = generateCandidates('Lợi nhuận VIB đạt 5.000 tỷ', lx4);
      expect(c).not.toContain('vib đạt');
      expect(c).toContain('vib');
    });
    it('rejects a candidate ending in a bare number/date not preceded by an entity', () => {
      const c = generateCandidates('Lãi ngân hàng ngày 12/11 tăng', lx4);
      expect(c).not.toContain('ngân hàng ngày 12/11');
      expect(c).not.toContain('ngân hàng ngày');
      expect(c).toContain('ngân hàng');
      expect(generateCandidates('Doanh thu tăng 15% quý ba', lx4)).not.toContain('tăng 15%');
    });
    it('keeps whole-word phrases and entity + number runs', () => {
      expect(generateCandidates('Thị trường giá vàng miếng hôm nay', lx4)).toContain('giá vàng miếng');
      expect(generateCandidates('Việt Nam đăng cai APEC 2027 tại Phú Quốc', lx4)).toContain('apec 2027');
    });
    it('keeps "goty 2026" mid-clause', () => {
      expect(generateCandidates('Sự kiện GOTY 2026 khai mạc', lx4)).toContain('goty 2026');
    });
  });
  it('keeps multi-syllable words whose edge syllable is a stop word', () => {
    const lx3 = buildLexicon(['kinh tế', 'chậm lại', 'ra mắt']);
    const c = generateCandidates('Kinh tế chậm lại khi iPhone ra mắt', lx3);
    expect(c).toContain('chậm lại');
    expect(c).toContain('ra mắt');
  });
});
