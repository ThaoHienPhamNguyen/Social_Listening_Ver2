import { describe, it, expect } from 'vitest';
import { nameRuns, buildAnchors } from '../../src/lib/keyword-quality/name-anchors';

describe('nameRuns', () => {
  it('finds multi-word names, splitting on dashes', () => {
    expect(nameRuns('Bích Phương - Tăng Duy Tân: Mối tình lệch 6 tuổi, 2 năm yêu kín tiếng')).toEqual([
      'bích phương',
      'tăng duy tân',
    ]);
  });

  it('bridges "của" inside an event name and drops a positional first word', () => {
    expect(nameRuns('Cà phê Robusta níu chân khách đến Ngày của Phở')).toEqual(['robusta', 'ngày của phở']);
    expect(nameRuns('Ngày của Phở đâu chỉ có mỗi phở')).toEqual(['ngày của phở']);
    expect(nameRuns('Đến Ngày của Phở 2026, người dân hào hứng')).toContain('ngày của phở');
  });

  it('ignores a lone capitalized first word', () => {
    expect(nameRuns('Một người trúng Vietlott hơn 52 tỷ đồng')).toEqual(['vietlott']);
    expect(nameRuns('Giá vàng hôm nay đi xuống')).toEqual([]);
  });

  it('finds nothing in Title Case or ALL CAPS clauses', () => {
    expect(nameRuns('Tuyệt Phẩm Bolero Siêu Ngọt Ngào Làm Cả Xóm Phê')).toEqual([]);
    expect(nameRuns('3 PHẢI 6 ĐỪNG QUÂN A.P')).toEqual([]);
  });

  it('ends a name at a comma', () => {
    expect(nameRuns('Bích Phương, Tăng Duy Tân dự lễ trao giải')).toEqual(['bích phương', 'tăng duy tân']);
    expect(nameRuns('Mưa lớn ở Hà Nội, Đà Nẵng và TP.HCM')).not.toContain('hà nội đà nẵng');
  });

  it('splits names joined by an unspaced dash', () => {
    expect(nameRuns('Bích Phương-Tăng Duy Tân công khai chuyện tình')).toEqual(['bích phương', 'tăng duy tân']);
  });

  it('reads NFD-encoded text the same as NFC', () => {
    expect(nameRuns('Đến Ngày của Phở 2026, người dân hào hứng'.normalize('NFD'))).toContain('ngày của phở');
  });
});

describe('buildAnchors', () => {
  it('keeps names shared by 2+ texts and drops ones that are too common', () => {
    const texts = [
      ...Array.from({ length: 9 }, (_, i) => `Tin số ${i} tại Việt Nam hôm nay`),
      'Tăng Duy Tân cầu hôn Bích Phương',
      'Phản ứng của Bích Phương khi Tăng Duy Tân cầu hôn',
      'Lễ hội tại Đà Lạt',
    ];
    const anchors = buildAnchors(texts);
    expect(anchors[9]).toEqual(['tăng duy tân']); // "bích phương" is only 2 syllables
    expect(anchors[0]).not.toContain('việt nam'); // in 9 of 12 texts: too common to link on
    expect(anchors[11]).toEqual([]); // "đà lạt" appears once: nothing to share
  });

  // 2026-11-12: "Lạng Sơn" linked an art show with a tourism plan. A 2-syllable
  // place name is too broad to tie two texts to one event on its own.
  it('only uses names of 3+ syllables as link anchors', () => {
    const anchors = buildAnchors([
      'Lạng Sơn tổ chức chương trình nghệ thuật',
      'Lạng Sơn phát triển 4 mô hình du lịch',
      'Tin vui cho Ngày của Phở',
      'Khách đông tại Ngày của Phở',
    ]);
    expect(anchors[0]).toEqual([]);
    expect(anchors[2]).toEqual(['ngày của phở']);
  });

  // "Người Hà Nội đổ xô…": the first word is capitalized only by position, so
  // "người hà nội" is not a name unless it also appears mid-sentence.
  it('needs a name to occur at least once away from the start of a clause', () => {
    const anchors = buildAnchors([
      'Người Hà Nội đổ xô đi ngắm hoa sưa',
      'Người Hà Nội xếp hàng mua bánh trung thu',
      'Mưa Hà Nội kéo dài suốt đêm',
      'Mưa Hà Nội gây ngập nhiều tuyến phố',
    ]);
    expect(anchors).toEqual([[], [], [], []]);
  });

  it('keeps a positional name that also occurs mid-sentence', () => {
    const anchors = buildAnchors([
      'Tăng Duy Tân cầu hôn Bích Phương',
      'Phản ứng của Bích Phương khi Tăng Duy Tân cầu hôn',
      'Ngày của Phở đâu chỉ có mỗi phở',
      'Cà phê Robusta níu chân khách đến Ngày của Phở',
    ]);
    expect(anchors[0]).toEqual(['tăng duy tân']);
    expect(anchors[2]).toEqual(['ngày của phở']);
  });

  it('never anchors on very common place names', () => {
    const anchors = buildAnchors([
      'Hội nghị tại Thành phố Hồ Chí Minh hôm nay',
      'Triển lãm mở cửa ở Thành phố Hồ Chí Minh',
      'Lễ hội lớn ở Hồ Chí Minh',
      'Tuần lễ thời trang ở Hồ Chí Minh',
      'Giải chạy ở TP Hồ Chí Minh',
      'Chợ phiên ở TP Hồ Chí Minh',
    ]);
    expect(anchors.flat()).toEqual([]);
  });
});
