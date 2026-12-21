import { describe, it, expect } from 'vitest';
import { buildLexicon } from '../../src/lib/keyword-quality/lexicon.js';
import type { StoryArticle } from '../../src/lib/stories/cluster.js';
import type { ScoredStory } from '../../src/lib/stories/build-stories.js';
import { absorbIntoTopics, displayName, findTopics, topicNames, type Topic } from '../../src/lib/stories/topics.js';

const lexicon = buildLexicon(['thanh', 'long', 'phim', 'giá', 'vàng']);

function unit(...xs: number[]): Float32Array {
  const n = Math.sqrt(xs.reduce((s, x) => s + x * x, 0));
  return new Float32Array(xs.map((x) => x / n));
}

const art = (title: string, url: string, categories: string[] = ['giai_tri']): StoryArticle => ({
  title,
  url,
  categories,
  snippet: '',
});

describe('topicNames', () => {
  it('keeps multi-syllable names and capitalized foreign words', () => {
    expect(topicNames("Robert Downey Jr. được khen trong 'Avengers: Doomsday'", lexicon)).toEqual(
      expect.arrayContaining(['robert downey jr', 'avengers', 'doomsday'])
    );
    expect(topicNames('Avengers: Doomsday phá kỷ lục phòng vé', lexicon)).toContain('avengers');
  });

  it('drops places, countries and generic words', () => {
    const names = topicNames('Trung Quốc mua vàng, Đà Nẵng đón khách, VN-Index giảm ở TPHCM, Concert Vietnam', lexicon);
    for (const n of ['trung quốc', 'đà nẵng', 'index', 'tphcm', 'concert', 'vietnam']) expect(names).not.toContain(n);
  });

  it('ignores Vietnamese words written without tone marks', () => {
    expect(topicNames('Ca sĩ Thanh Long ra phim mới', lexicon)).not.toContain('thanh');
    expect(topicNames('Ca sĩ Thanh Long ra phim mới', lexicon)).toContain('thanh long');
  });
});

describe('findTopics', () => {
  const close = [unit(1, 0.1, 0), unit(1, 0, 0.1), unit(1, 0.1, 0.1), unit(1, 0.05, 0)];

  it('needs three newspapers and coherent titles', () => {
    const today = [
      art('Avengers thu 100 tỷ', 'https://tuoitre.vn/1'),
      art('Avengers bị chê', 'https://vnexpress.net/2'),
      art('Fan Avengers ức chế', 'https://thanhnien.vn/3'),
      art('Avengers nhận điểm kém', 'https://vnexpress.net/4'),
    ];
    const topics = findTopics(today, close, [[]], lexicon);
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({ name: 'avengers', papers: 3, baseline: 0, growth: 3 });
    expect(topics[0].members.sort()).toEqual([0, 1, 2, 3]);

    expect(findTopics(today.slice(0, 2), close.slice(0, 2), [[]], lexicon)).toEqual([]);
  });

  it('rejects a name shared by unrelated titles', () => {
    const today = [
      art('Boeing giao máy bay', 'https://tuoitre.vn/1'),
      art('Boeing bị phạt', 'https://vnexpress.net/2'),
      art('Boeing tuyển người', 'https://thanhnien.vn/3'),
    ];
    const spread = [unit(1, 0, 0), unit(0, 1, 0), unit(0, 0, 1)];
    expect(findTopics(today, spread, [[]], lexicon)).toEqual([]);
  });

  it('scores against the papers that named it on prior days', () => {
    const today = [
      art('Avengers thu 100 tỷ', 'https://tuoitre.vn/1'),
      art('Avengers bị chê', 'https://vnexpress.net/2'),
      art('Fan Avengers ức chế', 'https://thanhnien.vn/3'),
    ];
    const prior = [[art('Avengers sắp chiếu', 'https://tuoitre.vn/9'), art('Avengers bán vé', 'https://vov.vn/8')], []];
    const [t] = findTopics(today, close.slice(0, 3), prior, lexicon);
    expect(t.baseline).toBe(1);
    expect(t.growth).toBe(2);
  });
});

describe('absorbIntoTopics', () => {
  const today = [
    art('Avengers thu 100 tỷ', 'https://tuoitre.vn/1'),
    art('Avengers: Doomsday thu 100 tỷ', 'https://vov.vn/2'),
    art('Avengers bị chê', 'https://vnexpress.net/3'),
    art('Avengers bị chê tệ nhất', 'https://thanhnien.vn/4'),
    art('Giá vàng giảm', 'https://tuoitre.vn/5', ['tai_chinh']),
    art('Giá vàng giảm mạnh', 'https://vnexpress.net/6', ['tai_chinh']),
  ];
  const vectors = [unit(1, 0.1, 0), unit(1, 0.12, 0), unit(1, 0, 0.1), unit(1, 0, 0.12), unit(0, 1, 0), unit(0, 1, 0.01)];
  const story = (name: string, idx: number[], growth: number): ScoredStory => ({
    name,
    members: idx.map((i) => today[i]),
    papers: new Set(idx.map((i) => new URL(today[i].url).host)).size,
    baseline: 0,
    growth,
    categories: today[idx[0]].categories,
  });
  const stories = [story('Avengers thu 100 tỷ', [0, 1], 2), story('Avengers bị chê', [2, 3], 2), story('Giá vàng giảm', [4, 5], 1)];

  it('replaces the stories a topic covers and keeps the rest', () => {
    const topics = findTopics(today, vectors, [[]], lexicon);
    const out = absorbIntoTopics(stories, topics, today, vectors);
    expect(out).toHaveLength(2);
    const topic = out.find((s) => s.topic === 'avengers')!;
    expect(topic.members).toHaveLength(4);
    expect(topic.papers).toBe(4);
    expect(topic.growth).toBe(4);
    expect(topic.name).toBe('Avengers');
    expect(out.find((s) => s.name === 'Giá vàng giảm')).toBeDefined();
    expect(out[0].topic).toBe('avengers');
  });

  it('leaves a story alone when the topic adds nothing to it', () => {
    const one = [story('Avengers thu 100 tỷ', [0, 1, 2, 3], 2)];
    const topics = findTopics(today, vectors, [[]], lexicon);
    expect(absorbIntoTopics(one, topics, today, vectors)).toEqual(one);
  });

  it('never reuses a story name for the topic headline', () => {
    const topics = findTopics(today, vectors, [[]], lexicon);
    const out = absorbIntoTopics(stories, topics, today, vectors);
    expect(new Set(out.map((s) => s.name)).size).toBe(out.length);
  });
});

describe('big topic edge cases', () => {
  it('keeps the growth of its hottest story', () => {
    const today = [
      art('Avengers thu 100 tỷ', 'https://tuoitre.vn/1'),
      art('Avengers: Doomsday thu 100 tỷ', 'https://vov.vn/2'),
      art('Avengers bị chê', 'https://vnexpress.net/3'),
    ];
    const vectors = [unit(1, 0.1, 0), unit(1, 0.12, 0), unit(1, 0, 0.1)];
    const prior = [[art('Avengers ra rạp', 'https://tuoitre.vn/9'), art('Avengers bán vé', 'https://vov.vn/8'), art('Avengers', 'https://vnexpress.net/7')]];
    const hot: ScoredStory = { name: 'Avengers thu 100 tỷ', members: today.slice(0, 2), papers: 2, baseline: 0, growth: 2, categories: ['giai_tri'] };
    const topics = findTopics(today, vectors, prior, lexicon);
    expect(topics[0].growth).toBe(0);
    const [row] = absorbIntoTopics([hot], topics, today, vectors);
    expect(row.topic).toBe('avengers');
    expect(row.growth).toBe(2);
  });

  it('ignores list titles that name many companies', () => {
    const t = 'Gửi 100 triệu tại BIDV, VietinBank, Vietcombank, Agribank, HDBank lãi bao nhiêu?';
    expect(topicNames(t, lexicon)).toEqual([]);
  });

  it('drops generic English business words', () => {
    expect(topicNames('Vietravel Airlines đổi tên, Saigontourist Group hợp tác', lexicon)).not.toEqual(
      expect.arrayContaining(['airlines'])
    );
    expect(topicNames('Saigontourist Group hợp tác', lexicon)).not.toContain('group');
    expect(topicNames('Vietravel Airlines đổi tên', lexicon)).toContain('vietravel');
  });
});

describe('line-ups', () => {
  it('keeps a title that lists singers', () => {
    expect(topicNames('V Concert: Danh ca Ngọc Sơn, Hương Lan bùng nổ bên Tóc Tiên, Hồ Ngọc Hà', lexicon)).toContain('hương lan');
  });
});

describe('displayName', () => {
  it('takes the name as written in the titles', () => {
    expect(displayName('hậu hoàng', ['Tin nhắn cuối cùng của Hậu Hoàng'])).toBe('Hậu Hoàng');
    expect(displayName('robert downey jr', ["Robert Downey Jr. được khen"])).toBe('Robert Downey Jr');
    expect(displayName('vietjet', ['Hãng VIETJET và Vietjet mở đường bay', 'Vietjet nhận tàu bay'])).toBe('Vietjet');
  });

  it('capitalizes each word when no title has it', () => {
    expect(displayName('thanh tùng', ['Không liên quan'])).toBe('Thanh Tùng');
  });
});

describe('displayName of a one-word brand', () => {
  it('keeps the word that usually follows it', () => {
    expect(displayName('harry', ["Tập đầu 'Harry Potter' được khen", 'Harry Potter: Canh bạc 200 triệu USD', 'Harry đi học'])).toBe('Harry Potter');
    expect(displayName('avengers', ['Avengers: Doomsday thu 100 tỉ', "'Avengers: Doomsday', bước hụt", 'Avengers bị chê'])).toBe('Avengers: Doomsday');
    expect(displayName('vietjet', ['Vietjet khai trương đường bay', 'Vietjet nhận tàu bay'])).toBe('Vietjet');
  });
});

describe("displayName of a brand named by its second word", () => {
  it("adds the capitalized word that usually comes before it", () => {
    expect(displayName("doomsday", ["Avengers: Doomsday vượt 100 tỉ", "'Avengers: Doomsday', bước hụt của Marvel", "Thù lao trong Avengers: Doomsday"])).toBe("Avengers: Doomsday");
  });
  it("keeps the name alone when no word usually comes before it", () => {
    expect(displayName("vietjet", ["Hãng Vietjet mở đường bay", "Vietjet nhận tàu bay", "Khách Vietjet tăng"])).toBe("Vietjet");
  });
});

describe("overlapping big topics", () => {
  const today = [
    art("Dàn sao hội tụ ở V Concert", "https://vtcnews.vn/0"),
    art("Hương Lan xuất hiện bất ngờ ở V Concert", "https://tuoitre.vn/1"),
    art("V Concert: Ngọc Sơn, Hương Lan bùng nổ", "https://vietnamnet.vn/2"),
    art("V Concert 2026: 30.000 khán giả", "https://nhandan.vn/3"),
    art("Hương Lan hát Dạ cổ hoài lang", "https://thanhnien.vn/4"),
    art("Nghệ sĩ Hương Lan, Ngọc Sơn hòa giọng", "https://vnexpress.net/5"),
  ];
  const vectors = today.map((_, i) => unit(1, 0.01 * i, 0));
  const topic = (name: string, members: number[], growth: number): Topic => ({ name, members, papers: members.length, baseline: 0, growth });

  it("merges a topic sharing half its articles with an earlier one into one row", () => {
    const out = absorbIntoTopics([], [topic("hương lan", [4, 2, 5, 1], 4), topic("v concert", [0, 1, 2, 3], 3.7)], today, vectors);
    expect(out).toHaveLength(1);
    expect(out[0].members).toHaveLength(6);
    expect(out[0].papers).toBe(6);
    expect(out[0].growth).toBe(4);
  });

  it("keeps topics apart when they share only one article", () => {
    const out = absorbIntoTopics([], [topic("hương lan", [4, 5, 1], 4), topic("v concert", [0, 1, 3], 3.7)], today, vectors);
    expect(out).toHaveLength(2);
  });
});

describe("merged topics named by their event", () => {
  const topic = (name: string, members: number[], growth: number): Topic => ({ name, members, papers: members.length, baseline: 0, growth });

  it("names a merged row by the English event name most headlines share", () => {
    const today = [
      art("Dàn sao hội tụ ở V Concert", "https://vtcnews.vn/0"),
      art("Hương Lan xuất hiện bất ngờ ở V Concert", "https://tuoitre.vn/1"),
      art("V Concert: Ngọc Sơn, Hương Lan bùng nổ", "https://vietnamnet.vn/2"),
      art("V Concert 2026: 30.000 khán giả", "https://nhandan.vn/3"),
      art("Hương Lan hát Dạ cổ hoài lang", "https://thanhnien.vn/4"),
      art("Nghệ sĩ Hương Lan, Ngọc Sơn hòa giọng", "https://vnexpress.net/5"),
    ];
    const vectors = today.map((_, i) => unit(1, 0.01 * i, 0));
    const out = absorbIntoTopics([], [topic("hương lan", [4, 2, 5, 1], 4), topic("v concert", [0, 1, 2, 3], 3.7)], today, vectors, lexicon);
    expect(out[0].name).toBe("V Concert");
  });

  it("finds an event name that is not itself a topic", () => {
    const today = [
      art("Hoàng Thùy Linh, Đan Trường thắng giải lớn tại Asia Top Awards 2026", "https://vtcnews.vn/0"),
      art("Đan Trường, Hoàng Thùy Linh thắng cúp Asia Top Awards", "https://vnexpress.net/1"),
      art("Ca sĩ Đan Trường bất ngờ được vinh danh ở tuổi 50", "https://vietnamnet.vn/2"),
      art("Hoàng Thùy Linh nhận giải", "https://thanhnien.vn/3"),
    ];
    const vectors = today.map((_, i) => unit(1, 0.01 * i, 0));
    const out = absorbIntoTopics([], [topic("hoàng thùy linh", [0, 1, 3], 4), topic("đan trường", [0, 1, 2], 3)], today, vectors, lexicon);
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe("Asia Top Awards");
  });

  it("keeps a Vietnamese name when no English event name is shared", () => {
    const today = [
      art("Hương Lan hát ở Long An", "https://vtcnews.vn/0"),
      art("Hương Lan và Thanh Long song ca", "https://tuoitre.vn/1"),
      art("Thanh Long, Hương Lan bùng nổ", "https://vietnamnet.vn/2"),
      art("Thanh Long hát", "https://nhandan.vn/3"),
    ];
    const vectors = today.map((_, i) => unit(1, 0.01 * i, 0));
    const out = absorbIntoTopics([], [topic("hương lan", [0, 1, 2], 4), topic("thanh long", [1, 2, 3], 3)], today, vectors, lexicon);
    expect(out[0].name).toBe("Hương Lan");
  });
});

describe("merged topic named by a film title", () => {
  it("reads 'Avengers: Doomsday' as one event name", () => {
    const today = [
      art("Robert Downey Jr. được khen trong 'Avengers: Doomsday'", "https://vnexpress.net/0"),
      art("Robert Downey Jr. nhận sao giữa cơn sốt 'Avengers: Doomsday'", "https://thanhnien.vn/1"),
      art("Robert Downey Jr. trở lại", "https://vov.vn/2"),
      art("Avengers: Doomsday công chiếu sớm", "https://nhandan.vn/3"),
    ];
    const vectors = today.map((_, i) => unit(1, 0.01 * i, 0));
    const t = (name: string, members: number[], growth: number): Topic => ({ name, members, papers: members.length, baseline: 0, growth });
    const out = absorbIntoTopics([], [t("robert downey jr", [0, 1, 2], 4), t("avengers", [0, 1, 3], 3)], today, vectors, lexicon);
    expect(out[0].name).toBe("Avengers: Doomsday");
  });
});
