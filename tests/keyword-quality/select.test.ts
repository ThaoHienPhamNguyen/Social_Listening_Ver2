import { describe, it, expect } from 'vitest';
import { selectKeywords } from '../../src/lib/keyword-quality/select.js';
import { FakeEmbedder } from '../fakes/fake-embedder.js';

const deg = (d: number): number[] => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)];

describe('selectKeywords', () => {
  it('keeps the candidate most similar to its text', async () => {
    const e = new FakeEmbedder({ t: deg(0), near: deg(10), far: deg(30) });
    const out = await selectKeywords(['t'], [['far', 'near']], e, { maxPerText: 1 });
    expect(out).toEqual([['near']]);
  });

  it('drops candidates below minScore', async () => {
    const e = new FakeEmbedder({ t: deg(0), good: deg(10), bad: deg(80) });
    const out = await selectKeywords(['t'], [['good', 'bad']], e);
    expect(out).toEqual([['good']]);
  });

  it('MMR prefers a diverse candidate over a near-duplicate', async () => {
    const e = new FakeEmbedder({ t: deg(0), a: deg(25), a2: deg(26), b: deg(-30) });
    const out = await selectKeywords(['t'], [['a', 'a2', 'b']], e, { maxPerText: 2 });
    expect(out[0]).toHaveLength(2);
    expect(out[0]).toContain('b');
    expect(out[0].filter((k) => k === 'a' || k === 'a2')).toHaveLength(1);
  });

  it('returns [] for a text without candidates and keeps alignment', async () => {
    const e = new FakeEmbedder({ t1: deg(0), t2: deg(0), c: deg(5) });
    const out = await selectKeywords(['t1', 't2'], [[], ['c']], e);
    expect(out).toEqual([[], ['c']]);
  });

  it('does not fail when all texts have no candidates', async () => {
    const e = new FakeEmbedder({ t: deg(0) });
    expect(await selectKeywords(['t'], [[]], e)).toEqual([[]]);
  });

  it('makes exactly 2 embed calls for 3 texts, deduping candidates', async () => {
    const e = new FakeEmbedder({ t1: deg(0), t2: deg(0), t3: deg(0), x: deg(5), y: deg(8) });
    await selectKeywords(['t1', 't2', 't3'], [['x'], ['x', 'y'], ['y']], e);
    expect(e.calls).toHaveLength(2);
    expect(e.calls[1].sort()).toEqual(['x', 'y']);
  });

  it('propagates embedder errors', async () => {
    const e = new FakeEmbedder({ t: deg(0) });
    await expect(selectKeywords(['t'], [['unknown']], e)).rejects.toThrow();
  });
});
