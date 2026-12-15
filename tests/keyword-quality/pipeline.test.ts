import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildLexicon } from '../../src/lib/keyword-quality/lexicon';
import { generateCandidates } from '../../src/lib/keyword-quality/candidates';
import { eventLabelFromTexts } from '../../src/lib/keyword-quality/event-label';
import { KeywordPipeline, isLocalPipelineEnabled } from '../../src/lib/keyword-quality/pipeline';
import { extractKeywords } from '../../src/lib/keyword-extractor';
import { MAX_TOPICS_PER_TEXT } from '../../src/lib/keyword-quality/config';
import { FakeEmbedder } from '../fakes/fake-embedder';
import { FakeTopicExtractor } from '../fakes/fake-topic-extractor';

const lx = buildLexicon(['nhà đầu tư', 'tăng trưởng', 'tài chính', 'lãi suất', 'giảm', 'ngân hàng', 'tiếp tục']);
const deg = (d: number): number[] => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)];

const T = 'Nhà đầu tư lo lãi suất ngân hàng giảm';

function vectorsFor(texts: string[], extra: Record<string, number[]> = {}): Record<string, number[]> {
  const v: Record<string, number[]> = { ...extra };
  for (const t of texts) {
    v[t] = deg(0);
    for (const c of generateCandidates(t, lx)) v[c] ??= deg(10);
    // Repeated copies of a text form an event group whose label is built from
    // the titles (event-label.ts); canonicalize embeds that label too.
    const label = eventLabelFromTexts([t, t], lx);
    if (label) v[label] ??= deg(10);
  }
  return v;
}

afterEach(() => vi.restoreAllMocks());

describe('KeywordPipeline', () => {
  it('full tier outputs only whole-word phrases', async () => {
    const p = new KeywordPipeline({ lexicon: lx, embedder: new FakeEmbedder(vectorsFor([T])), recentKeywords: async () => [] });
    const r = await p.run('rss', [T]);
    expect(r.tier).toBe('full');
    expect(r.topicsPerText[0].length).toBeGreaterThan(0);
    for (const k of r.topicsPerText[0]) expect(generateCandidates(T, lx)).toContain(k);
    expect(r.topicsPerText[0]).not.toContain('nhà đầu');
    expect(p.degradations).toEqual([]);
  });

  it('AI phrases are subject to minScore', async () => {
    const ai = new FakeTopicExtractor();
    ai.topicsByText[T] = ['ai tốt', 'ai xấu'];
    const e = new FakeEmbedder(vectorsFor([T], { 'ai tốt': deg(5), 'ai xấu': deg(85) }));
    const p = new KeywordPipeline({ lexicon: lx, embedder: e, ai, recentKeywords: async () => [] });
    const r = await p.run('rss', [T]);
    expect(r.topicsPerText[0]).toContain('ai tốt');
    expect(r.topicsPerText[0]).not.toContain('ai xấu');
  });

  it('AI failure trips the circuit breaker, per instance, without degrading', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const ai = new FakeTopicExtractor();
    ai.shouldThrow = true;
    const texts = Array.from({ length: 5 }, () => T);
    const p = new KeywordPipeline({ lexicon: lx, embedder: new FakeEmbedder(vectorsFor([T])), ai, aiChunkSize: 2, recentKeywords: async () => [] });
    const r = await p.run('rss', texts);
    expect(ai.calls).toHaveLength(1);
    await p.run('rss', texts);
    expect(ai.calls).toHaveLength(1);
    expect(r.tier).toBe('full');
    expect(p.degradations).toEqual([]);
    const warns = log.mock.calls.filter((c) => String(c[0]).startsWith('::warning::'));
    expect(warns).toHaveLength(1);
  });

  it('recentKeywords failure is not a degradation', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = new KeywordPipeline({
      lexicon: lx,
      embedder: new FakeEmbedder(vectorsFor([T])),
      recentKeywords: async () => {
        throw new Error('db down');
      },
    });
    const r = await p.run('rss', [T]);
    expect(r.tier).toBe('full');
    expect(p.degradations).toEqual([]);
    expect(err).toHaveBeenCalled();
  });

  it('embedder failure degrades to dictionary-only with entity/multi-word preference', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = {
      embed: async (): Promise<Float32Array[]> => {
        throw new Error('model down');
      },
    };
    const text = 'iPhone 15 Pro Max ra mắt, nhà đầu tư lo lãi suất ngân hàng giảm';
    const p = new KeywordPipeline({ lexicon: lx, embedder: bad, recentKeywords: async () => [] });
    const r = await p.run('youtube', [text]);
    expect(r.tier).toBe('dictionary-only');
    const cands = generateCandidates(text, lx);
    expect(r.topicsPerText[0]).toHaveLength(MAX_TOPICS_PER_TEXT);
    for (const k of r.topicsPerText[0]) expect(cands).toContain(k);
    expect(r.topicsPerText[0].some((k) => /\d/.test(k))).toBe(true);
    expect(p.degradations).toHaveLength(1);
    expect(p.degradations[0]).toContain('youtube');
    expect(err).toHaveBeenCalled();
  });

  it('collapses an event to one keyword in the full tier', async () => {
    const texts = [T, `${T} hôm nay`, `${T} tuần này`];
    const v = vectorsFor(texts);
    const p = new KeywordPipeline({ lexicon: lx, embedder: new FakeEmbedder(v), recentKeywords: async () => [] });
    const r = await p.run('rss', texts);
    expect(r.tier).toBe('full');
    expect(p.lastEventGroups?.source).toBe('rss');
    expect(p.lastEventGroups?.groups).toHaveLength(1);
    const label = p.lastEventGroups!.groups[0].label;
    expect(r.topicsPerText).toEqual([[label], [label], [label]]);
  });

  it('ignoreKeyword removes keywords before grouping so they cannot link texts', async () => {
    const a = 'Karaoke tăng trưởng tài chính';
    const b = 'Karaoke lãi suất ngân hàng';
    const v = vectorsFor([a, b], { 'tăng trưởng': deg(30), 'tài chính': deg(-30), 'lãi suất': deg(60), 'ngân hàng': deg(-60), 'tăng trưởng tài chính': deg(20), 'lãi suất ngân hàng': deg(-20) });
    const mk = (ignoreKeyword?: (k: string) => boolean) =>
      new KeywordPipeline({ lexicon: lx, embedder: new FakeEmbedder(v), recentKeywords: async () => [], ignoreKeyword });
    const base = mk();
    const r0 = await base.run('youtube', [a, b]);
    expect(base.lastEventGroups?.groups).toHaveLength(1);
    expect(r0.topicsPerText[0]).toEqual(r0.topicsPerText[1]);

    const p = mk((k) => k === 'karaoke');
    const r = await p.run('youtube', [a, b]);
    expect(r.tier).toBe('full');
    expect(p.lastEventGroups?.groups).toEqual([]);
    expect(r.topicsPerText[0].length).toBeGreaterThan(0);
    expect(r.topicsPerText[1].length).toBeGreaterThan(0);
    expect(r.topicsPerText[0]).not.toEqual(r.topicsPerText[1]);
    for (const t of r.topicsPerText) for (const k of t) expect(k).not.toBe('karaoke');
  });

  it('lastEventGroups is an empty list for an empty full-tier run', async () => {
    const p = new KeywordPipeline({ lexicon: lx, embedder: new FakeEmbedder({}) });
    await p.run('rss', []);
    expect(p.lastEventGroups).toEqual({ source: 'rss', groups: [] });
  });

  it('lastEventGroups resets to null when a later run degrades', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const texts = [T, `${T} hôm nay`];
    let broken = false;
    const inner = new FakeEmbedder(vectorsFor(texts));
    const embedder = {
      embed: async (t: string[]): Promise<Float32Array[]> => {
        if (broken) throw new Error('model down');
        return inner.embed(t);
      },
    };
    const p = new KeywordPipeline({ lexicon: lx, embedder, recentKeywords: async () => [] });
    await p.run('rss', texts);
    expect(p.lastEventGroups).not.toBeNull();
    broken = true;
    const r = await p.run('rss', texts);
    expect(r.tier).toBe('dictionary-only');
    expect(p.lastEventGroups).toBeNull();
  });

  it('dictionary-only tier does not group', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = {
      embed: async (): Promise<Float32Array[]> => {
        throw new Error('model down');
      },
    };
    const p = new KeywordPipeline({ lexicon: lx, embedder: bad, recentKeywords: async () => [] });
    const r = await p.run('rss', [T, T]);
    expect(r.tier).toBe('dictionary-only');
    expect(p.lastEventGroups).toBeNull();
  });

  it('lexicon failure degrades to legacy-regex', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = new KeywordPipeline({
      lexicon: () => {
        throw new Error('no file');
      },
    });
    const texts = ['Bitcoin tăng mạnh hôm nay', 'Giá vàng giảm'];
    const r = await p.run('rss', texts);
    expect(r.tier).toBe('legacy-regex');
    expect(r.topicsPerText).toEqual(texts.map((t) => extractKeywords(t)));
    expect(p.degradations).toHaveLength(1);
  });

  it('never rejects: a failure that also breaks the dictionary-only tier falls back to legacy-regex', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = false;
    const flaky = {
      has: (w: string) => {
        if (broken) throw new Error('lexicon gone');
        return lx.has(w);
      },
      maxWordSyllables: lx.maxWordSyllables,
    };
    const bad = {
      embed: async (): Promise<Float32Array[]> => {
        broken = true;
        throw new Error('model down');
      },
    };
    const texts = ['Bitcoin tăng mạnh hôm nay', 'Giá vàng giảm'];
    const p = new KeywordPipeline({ lexicon: flaky, embedder: bad, recentKeywords: async () => [] });
    const r = await p.run('threads', texts);
    expect(r.tier).toBe('legacy-regex');
    expect(r.topicsPerText).toEqual(texts.map((t) => extractKeywords(t)));
    expect(p.degradations.some((d) => d.includes('threads') && d.includes('lexicon gone'))).toBe(true);
  });

  it('clamps AI results to their chunk and ignores non-array entries', async () => {
    const texts = ['Nhà đầu tư lo lãi suất', 'Ngân hàng giảm lãi suất', 'Lãi suất tiếp tục giảm'];
    const calls: string[][] = [];
    const ai = {
      extractTopics: async (chunk: string[]): Promise<string[][]> => {
        calls.push(chunk);
        // First chunk: a non-array entry and one entry too many; second chunk: nothing.
        return calls.length === 1 ? ([['ai một'], 'chuỗi', ['tràn']] as unknown as string[][]) : [];
      },
    };
    const v: Record<string, number[]> = { 'ai một': deg(1), 'tràn': deg(0), 'chuỗi': deg(0) };
    for (const t of texts) {
      v[t] = deg(0);
      for (const c of generateCandidates(t, lx)) v[c] ??= deg(10);
    }
    const p = new KeywordPipeline({ lexicon: lx, embedder: new FakeEmbedder(v), ai, aiChunkSize: 2, recentKeywords: async () => [] });
    const r = await p.run('rss', texts);
    expect(r.tier).toBe('full');
    expect(p.degradations).toEqual([]);
    expect(r.topicsPerText[0]).toContain('ai một');
    expect(r.topicsPerText[1]).not.toContain('chuỗi');
    expect(r.topicsPerText[2]).not.toContain('tràn');
  });

  // Event labels come from titles and are never in the candidate pool; the
  // stored label must still win the next day or the name flips daily.
  it("reuses yesterday's event label, but never a 2-syllable legacy fragment", async () => {
    const texts = [T, `${T} hôm nay`];
    const label = eventLabelFromTexts(texts, lx)!;
    const stored = 'tăng duy tân cầu hôn bích phương';
    const v = vectorsFor(texts, { [label]: deg(10), [stored]: deg(11), 'hóa việt': deg(10) });
    const run = async (history: string[]) =>
      (await new KeywordPipeline({ lexicon: lx, embedder: new FakeEmbedder(v), recentKeywords: async () => history }).run('rss', texts))
        .topicsPerText;
    expect(await run([stored])).toEqual([[stored], [stored]]);
    expect(await run(['hóa việt'])).toEqual([[label], [label]]);
  });

  describe('canonical history hygiene', () => {
    const lxg = buildLexicon(['giá vàng', 'tăng']);
    const text = 'Giá vàng miếng tăng';
    const vectors = (extra: Record<string, number[]>): Record<string, number[]> => {
      const v: Record<string, number[]> = { [text]: deg(0), ...extra };
      for (const c of generateCandidates(text, lxg)) v[c] ??= deg(80);
      return v;
    };

    it('only reuses history names present in this run\'s candidate pool', async () => {
      // 'hóa việt' (legacy fragment, not in today's pool) is the closest history match,
      // but must never be chosen; 'giá vàng miếng' is in the pool and takes the group.
      const e = new FakeEmbedder(vectors({ 'giá vàng': deg(5), 'giá vàng miếng': deg(7), 'hóa việt': deg(5) }));
      const p = new KeywordPipeline({ lexicon: lxg, embedder: e, recentKeywords: async () => ['hóa việt', 'giá vàng miếng'] });
      const r = await p.run('rss', [text]);
      expect(r.tier).toBe('full');
      expect(r.topicsPerText[0]).toEqual(['giá vàng miếng']);
    });

    // Production 2026-12-15: names stored by runs before the fragment filters
    // existed kept pulling clean keywords back onto themselves.
    it('never reuses a stored name that fails the fragment filters, however long', async () => {
      const e = new FakeEmbedder(vectors({ 'giá vàng': deg(5), 'giá vàng miếng': deg(9), 'giá vàng 6 triệu tỷ đồng': deg(5) }));
      const p = new KeywordPipeline({
        lexicon: lxg,
        embedder: e,
        recentKeywords: async () => ['giá vàng 6 triệu tỷ đồng', 'giá vàng miếng'],
      });
      const r = await p.run('rss', [text]);
      expect(r.topicsPerText[0]).not.toContain('giá vàng 6 triệu tỷ đồng');
    });

    it("keeps history names that this run's AI phrases returned", async () => {
      const ai = new FakeTopicExtractor();
      ai.topicsByText[text] = ['vàng miếng sjc'];
      const e = new FakeEmbedder(vectors({ 'giá vàng': deg(5), 'vàng miếng sjc': deg(6) }));
      const p = new KeywordPipeline({ lexicon: lxg, embedder: e, ai, recentKeywords: async () => ['vàng miếng sjc'] });
      const r = await p.run('rss', [text]);
      expect(r.topicsPerText[0]).toEqual(['vàng miếng sjc']);
    });
  });

  it('empty texts short-circuit', async () => {
    const e = new FakeEmbedder({});
    const p = new KeywordPipeline({
      lexicon: () => {
        throw new Error('x');
      },
      embedder: e,
    });
    expect(await p.run('rss', [])).toEqual({ topicsPerText: [], tier: 'full' });
    expect(e.calls).toHaveLength(0);
  });
});

describe('isLocalPipelineEnabled', () => {
  it('is true only for exactly "local"', () => {
    expect(isLocalPipelineEnabled({ KEYWORD_PIPELINE: 'local' })).toBe(true);
    expect(isLocalPipelineEnabled({ KEYWORD_PIPELINE: 'LOCAL' })).toBe(false);
    expect(isLocalPipelineEnabled({ KEYWORD_PIPELINE: '1' })).toBe(false);
    expect(isLocalPipelineEnabled({})).toBe(false);
  });
});
