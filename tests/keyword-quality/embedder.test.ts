import { describe, it, expect } from 'vitest';
import { cosine, TransformersEmbedder } from '../../src/lib/keyword-quality/embedder.js';
import { FakeEmbedder } from '../fakes/fake-embedder.js';

describe('cosine', () => {
  it('is 1 for identical normalized vectors', () => {
    const a = Float32Array.from([0.6, 0.8]);
    expect(cosine(a, a)).toBeCloseTo(1, 6);
  });
  it('is 0 for orthogonal vectors', () => {
    expect(cosine(Float32Array.from([1, 0]), Float32Array.from([0, 1]))).toBeCloseTo(0, 6);
  });
});

describe('FakeEmbedder', () => {
  it('normalizes vectors and records calls', async () => {
    const f = new FakeEmbedder({ a: [3, 4], b: [0, 2] });
    const out = await f.embed(['a', 'b']);
    expect(out[0][0]).toBeCloseTo(0.6, 6);
    expect(out[0][1]).toBeCloseTo(0.8, 6);
    expect(out[1][1]).toBeCloseTo(1, 6);
    expect(f.calls).toEqual([['a', 'b']]);
  });
  it('throws on unknown text', async () => {
    await expect(new FakeEmbedder({}).embed(['x'])).rejects.toThrow(/unknown text/);
  });
});

describe.skipIf(!process.env.RUN_MODEL_TESTS)('TransformersEmbedder (real model)', () => {
  it('ranks near-paraphrase above unrelated text', async () => {
    const e = new TransformersEmbedder();
    const v = await e.embed(['giá vàng tăng', 'giá vàng hôm nay tăng mạnh', 'đội tuyển bóng đá']);
    const near = cosine(v[0], v[1]);
    const far = cosine(v[0], v[2]);
    expect(near).toBeGreaterThan(far);
    for (const x of v) expect(Math.abs(Math.hypot(...x) - 1)).toBeLessThan(1e-3);
  }, 300_000);
});
