import { describe, it, expect } from 'vitest';
import { canonicalize } from '../../src/lib/keyword-quality/canonicalize.js';
import { FakeEmbedder } from '../fakes/fake-embedder.js';

const vecs = {
  a: [1, 0, 0],
  'a mv': [0.99, 0.1, 0],
  'a official mv': [0.98, 0.12, 0],
  b: [0, 1, 0],
  c: [0, 0, 1],
};

describe('canonicalize', () => {
  it('returns [] for empty input and keeps empty texts empty', async () => {
    const e = new FakeEmbedder(vecs);
    expect(await canonicalize([], [], e)).toEqual([]);
    expect(await canonicalize([[], []], [], e)).toEqual([[], []]);
  });

  it('collapses variants to the one present in most texts', async () => {
    const e = new FakeEmbedder(vecs);
    const out = await canonicalize([['a mv'], ['a mv'], ['a']], [], e);
    expect(out).toEqual([['a mv'], ['a mv'], ['a mv']]);
  });

  it('breaks frequency ties toward the shorter keyword', async () => {
    const e = new FakeEmbedder(vecs);
    const out = await canonicalize([['a official mv'], ['a']], [], e);
    expect(out).toEqual([['a'], ['a']]);
  });

  it('keeps variants below threshold separate', async () => {
    const e = new FakeEmbedder(vecs);
    const out = await canonicalize([['a', 'b'], ['c']], [], e);
    expect(out).toEqual([['a', 'b'], ['c']]);
  });

  it('emits the canonical once for a text with two variants', async () => {
    const e = new FakeEmbedder(vecs);
    const out = await canonicalize([['a', 'a mv'], ['a']], [], e);
    expect(out).toEqual([['a'], ['a']]);
  });

  it('prefers an existing stored keyword over a more frequent variant', async () => {
    const e = new FakeEmbedder(vecs);
    const out = await canonicalize([['a mv'], ['a mv'], ['a mv']], ['a official mv'], e);
    expect(out).toEqual([['a official mv'], ['a official mv'], ['a official mv']]);
  });

  it('ignores existing keywords below threshold; embeds existing only when non-empty', async () => {
    const e = new FakeEmbedder(vecs);
    expect(await canonicalize([['a']], ['b'], e)).toEqual([['a']]);
    expect(e.calls).toHaveLength(2);
    const e2 = new FakeEmbedder(vecs);
    await canonicalize([['a']], [], e2);
    expect(e2.calls).toHaveLength(1);
  });

  it('propagates embedder errors', async () => {
    const e = new FakeEmbedder({});
    await expect(canonicalize([['zzz']], [], e)).rejects.toThrow();
  });
});
