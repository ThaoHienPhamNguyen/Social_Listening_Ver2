import type { Embedder } from '../../src/lib/keyword-quality/embedder.js';

function normalize(v: number[]): Float32Array {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return Float32Array.from(v.map((x) => x / norm));
}

export class FakeEmbedder implements Embedder {
  calls: string[][] = [];
  constructor(private readonly vectors: Record<string, number[]>) {}

  async embed(texts: string[]): Promise<Float32Array[]> {
    this.calls.push([...texts]);
    return texts.map((t) => {
      const v = this.vectors[t];
      if (!v) throw new Error(`FakeEmbedder: unknown text "${t}"`);
      return normalize(v);
    });
  }
}
