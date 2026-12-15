import { describe, it, expect } from 'vitest';
import { buildLexicon } from '../../src/lib/keyword-quality/lexicon';
import { generateCandidates, generateCandidatesForTexts } from '../../src/lib/keyword-quality/candidates';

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
  // Production 2026-12-14 "Từ khóa nổi bật": clause fragments and bare amounts.
  it('drops candidates cut at a conjunction or aspect adverb', () => {
    const lx2 = buildLexicon(['nhà đất', 'giá vàng', 'tăng']);
    const c = generateCandidates('Giá vàng sắp tăng nhưng nhà đất đứng yên', lx2);
    expect(c).toContain('giá vàng');
    expect(c).toContain('nhà đất');
    expect(c).not.toContain('vàng sắp');
    expect(c).not.toContain('giá vàng sắp');
    expect(c).not.toContain('nhưng nhà đất');
  });
  it('drops bare amounts and amounts not attached to an entity', () => {
    const lx2 = buildLexicon(['bảo vệ', 'tỷ đồng', 'trúng']);
    const c = generateCandidates('Chi 1,8 tỷ đồng, bảo vệ 3.000 tỷ, hơn 52 tỉ', lx2);
    for (const bad of ['1,8 tỷ đồng', '1,8 tỷ', 'bảo vệ 3.000 tỷ', 'hơn 52 tỉ', '52 tỉ']) expect(c).not.toContain(bad);
    expect(c).toContain('bảo vệ');
    const v = generateCandidates('Khách trúng Vietlott 52 tỷ đồng', lx2);
    expect(v).toContain('vietlott 52 tỷ đồng');
    const lx3 = buildLexicon(['tỷ đồng', 'mở đường', 'đồng bằng', 'đầu tư']);
    const u = generateCandidates('Chi 11.668 tỷ đồng mở đường ở đồng bằng, đầu tư nhưng phải bán', lx3);
    for (const bad of ['tỷ đồng', 'tỷ đồng mở đường', 'đầu tư nhưng phải']) expect(u).not.toContain(bad);
    expect(u).toContain('mở đường');
    expect(u).toContain('đồng bằng');
    expect(generateCandidates('Giá heo hơi 200.000 đồng/kg', lx3)).not.toContain('200.000 đồng/kg');
  });
  it('drops short phrases that open on a count but keeps long event names', () => {
    const lx4 = buildLexicon(['chuyến bay', 'toàn quốc kháng chiến']);
    expect(generateCandidates('Hủy 20 chuyến bay', lx4)).not.toContain('20 chuyến bay');
    expect(generateCandidates('Kỷ niệm 80 năm toàn quốc kháng chiến', lx4)).toContain('80 năm toàn quốc kháng chiến');
  });
  // Production 2026-12-14: "song hye kyo không ngờ", a subject cut mid-predicate.
  it('drops candidates holding a negation or modal word, but keeps nouns that start with one', () => {
    const lx5 = buildLexicon(['không ngờ', 'không gian', 'doanh nghiệp', 'du lịch']);
    const c = generateCandidates('Tình cũ của Song Hye Kyo không ngờ có ngày này', lx5);
    expect(c).toContain('song hye kyo');
    expect(c.some((p) => p.includes('không ngờ'))).toBe(false);
    const d = generateCandidates('Doanh nghiệp cần bỏ rào cản cho không gian du lịch', lx5);
    expect(d).not.toContain('doanh nghiệp cần bỏ');
    expect(d).toContain('không gian du lịch');
    const lx8 = buildLexicon(['nợ xấu', 'ngân hàng', 'có thể', 'đạt đỉnh', 'phó tổng giám đốc', 'sa thải']);
    const e = generateCandidates('Nợ xấu ngân hàng có thể đạt đỉnh, phó tổng giám đốc bị sa thải', lx8);
    for (const bad of ['ngân hàng có thể', 'phó tổng giám đốc bị', 'bị sa thải']) expect(e).not.toContain(bad);
    expect(e).toContain('nợ xấu ngân hàng');
    expect(e).toContain('sa thải');
  });
  // Production 2026-12-15 event labels.
  it('drops phrases ending on a word that needs a follower or starting on one that needs a preceder', () => {
    const lx9 = buildLexicon(['chạy đua', 'công ty', 'cao nhất', 'kỷ lục']);
    const c = generateCandidates('Chạy đua đón siêu bão, công ty AI do ông Hiếu lập, giá cao nhất năm', lx9);
    for (const bad of ['chạy đua đón siêu', 'công ty ai do', 'nhất năm']) expect(c).not.toContain(bad);
  });
});

describe('generateCandidatesForTexts', () => {
  // Production 2026-12-14: "màu văn hóa" came only from "Sắc màu văn hóa ...".
  it('drops a phrase that always sits next to the same word, keeping the longer phrase', () => {
    const lx6 = buildLexicon(['sắc', 'màu', 'văn hóa', 'triển lãm', 'lễ hội', 'dân gian']);
    const [a, b] = generateCandidatesForTexts(
      ['Triển lãm sắc màu văn hóa ASEAN', 'Sắc màu văn hóa dân gian tại lễ hội'],
      lx6
    );
    for (const c of [a, b]) {
      expect(c).not.toContain('màu văn hóa');
      expect(c).toContain('sắc màu văn hóa');
    }
  });
  it('keeps a repeated phrase whose neighbours differ, and leaves one-off phrases alone', () => {
    const lx7 = buildLexicon(['giá vàng', 'thế giới', 'trong nước', 'tăng', 'giảm']);
    const [a, b] = generateCandidatesForTexts(['Giá vàng thế giới giảm', 'Giá vàng trong nước tăng'], lx7);
    expect(a).toContain('giá vàng');
    expect(b).toContain('giá vàng');
    expect(a).toContain('thế giới');
  });
});
