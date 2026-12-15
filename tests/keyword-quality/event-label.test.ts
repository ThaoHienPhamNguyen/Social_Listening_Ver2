import { describe, it, expect } from 'vitest';
import { eventLabelFromTexts, withSubject } from '../../src/lib/keyword-quality/event-label';
import { loadLexicon } from '../../src/lib/keyword-quality/lexicon';

// Real event groups from 2026-12-13. User wants a label that says what
// happened AND the detail ("trúng vietlott 52 tỷ đồng"), not just "52 tỷ đồng".
const lx = loadLexicon();

describe('eventLabelFromTexts', () => {
  it('builds a label with both the action and the detail', () => {
    const label = eventLabelFromTexts(
      [
        'Một khách hàng trúng Jackpot hơn 52 tỷ đồng',
        'Cuối tuần, một người trúng Vietlott hơn 52 tỷ đồng',
        'Một người trúng Vietlott hơn 52 tỷ đồng',
      ],
      lx
    );
    expect(label).toContain('trúng vietlott 52 tỷ đồng');
  });

  it('uses the event name shared by the titles', () => {
    expect(
      eventLabelFromTexts(
        [
          "Thưởng thức trà chanh miễn phí, chọn tour du lịch 'may đo' tại Ngày của Phở",
          'Cà phê Robusta níu chân khách đến Ngày của Phở',
          'Ngày của Phở đâu chỉ có mỗi phở, còn có sắc màu OCOP và thực phẩm tiện lợi',
        ],
        lx
      )
    ).toBe('ngày của phở');
  });

  it('keeps a person name with the action', () => {
    expect(
      eventLabelFromTexts(
        [
          'Tăng Duy Tân cầu hôn Bùi Bích Phương',
          "Tăng Duy Tân cầu hôn Bích Phương: 'Sau bao ngày cố gắng đã có danh phận'",
          'Phản ứng của Bích Phương khi Tăng Duy Tân cầu hôn',
        ],
        lx
      )
    ).toBe('tăng duy tân cầu hôn');
  });

  it('adds the shared names when the phrase has no subject', () => {
    const label = eventLabelFromTexts(
      [
        'Bích Phương - Tăng Duy Tân: Mối tình lệch 6 tuổi, 2 năm yêu kín tiếng',
        '2 năm yêu kín tiếng của Tăng Duy Tân và Bích Phương',
      ],
      lx
    );
    expect(label).toContain('2 năm yêu kín tiếng');
    expect(label).toContain('tăng duy tân');
    expect(label).toContain('bích phương');
  });

  // 2026-11-12 eval: "một: triển lãm bát thương", "usd: nước ngoài của doanh nghiệp lên".
  it('only prefixes subject names of 2-4 syllables and trims trailing verbs', () => {
    const a = eventLabelFromTexts(
      [
        'Nghệ thuật góp tiếng nói về bình đẳng giới qua triển lãm "Một bát thương"',
        'Khai mạc triển lãm "Một bát thương": Diễn đàn kết nối',
      ],
      lx
    );
    expect(a).not.toMatch(/^một:/);
    const b = eventLabelFromTexts(
      [
        'Nâng hạn mức vay nước ngoài của doanh nghiệp lên tối đa 10 tỷ USD',
        'Nâng hạn mức vay thương mại nước ngoài của doanh nghiệp lên 10 tỉ USD',
      ],
      lx
    );
    expect(b).not.toMatch(/^usd:/);
    expect(b).not.toMatch(/ lên$/);
  });

  it('caps the label length for identical long titles', () => {
    const t = 'Lãi suất BIDV mới nhất ngày 13/12: Gửi tiết kiệm 100 triệu đồng nhận được bao nhiêu tiền lãi?';
    const label = eventLabelFromTexts([t, t], lx);
    expect(label).not.toBeNull();
    expect(label!.split(' ').length).toBeLessThanOrEqual(8);
    expect(label).toContain('lãi suất bidv');
  });

  // A date in the label makes the name change every day.
  it('drops a trailing date from the label', () => {
    const t = 'Lãi suất BIDV mới nhất ngày 13/12: Gửi tiết kiệm 100 triệu đồng nhận được bao nhiêu tiền lãi?';
    expect(eventLabelFromTexts([t, t], lx)).toBe('lãi suất bidv mới nhất');
  });

  it('keeps a filler word that is not followed by a number', () => {
    const a = eventLabelFromTexts(
      [
        'Nghệ thuật góp tiếng nói về bình đẳng giới qua triển lãm "Một bát thương"',
        'Khai mạc triển lãm "Một bát thương": Diễn đàn kết nối',
      ],
      lx
    );
    expect(a).toContain('triển lãm một bát thương');
  });

  it('ranks phrases by their earliest position across all members', () => {
    // "xa…xe" opens member 1; "ya…ye" never opens a member. The first member
    // alone would favor "ya…ye" (earlier in ITS first clause).
    const label = eventLabelFromTexts(['qq ya yb yc yd ye: xa xb xc xd xe', 'xa xb xc xd xe: zz ya yb yc yd ye'], lx);
    expect(label).toBe('xa xb xc xd xe');
  });
});

describe('withSubject', () => {
  it('matches a shared name only on word boundaries', () => {
    expect(withSubject('giải thưởng lê nam bộ', ['Khán giả mê Lê Na', 'Hôm nay Lê Na kể chuyện'])).toBe(
      'lê na: giải thưởng lê nam bộ'
    );
    expect(withSubject('lê na kể chuyện', ['Khán giả mê Lê Na', 'Hôm nay Lê Na kể chuyện'])).toBe(
      'lê na kể chuyện'
    );
  });
});

describe('eventLabelFromTexts (null case)', () => {
  it('returns null when the titles share no multi-syllable phrase', () => {
    expect(eventLabelFromTexts(['Giá xăng tăng mạnh', 'Đội tuyển thắng đậm'], lx)).toBeNull();
  });
});

describe('eventLabelFromTexts (shared words after the label)', () => {
  // Production 2026-12-14: 8 gold articles shared only "giá vàng"; most said "giảm" later.
  it('extends the label with a word most members use later in the clause, skipping time words', () => {
    const label = eventLabelFromTexts(
      [
        'Giá vàng thế giới giảm mạnh',
        'Giá vàng trong nước, quốc tế cùng giảm',
        'Giá vàng giảm sau vài ngày đứng im',
        'Giá vàng hôm nay: thị trường ảm đạm',
        'Giá vàng hôm nay: vàng nhẫn giảm',
        'Giá vàng thế giới giảm tối nay',
      ],
      lx
    );
    expect(label).toBe('giá vàng giảm');
  });
});

describe('eventLabelFromTexts (fragment labels)', () => {
  // Production 2026-12-15: labels bypassed the candidate fragment filters.
  it('never returns a bare amount or a clause fragment as the label', () => {
    const label = eventLabelFromTexts(
      ['Dư nợ đạt 6 triệu tỷ đồng cuối năm', 'Tín dụng vượt 6 triệu tỷ đồng', 'Cho vay lên 6 triệu tỷ đồng'],
      lx
    );
    expect(label).not.toBe('6 triệu tỷ đồng');
  });
});
