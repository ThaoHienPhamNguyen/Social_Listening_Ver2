import { pipeline, env } from '@huggingface/transformers';
import { DEFAULT_MODEL_ID } from './config.js';

export interface Embedder {
  /** Returns L2-normalized vectors, in the same order as `texts`. */
  embed(texts: string[]): Promise<Float32Array[]>;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

const BATCH_SIZE = 64;

type FeatureExtractor = (
  texts: string[],
  opts: { pooling: 'mean'; normalize: boolean },
) => Promise<{ data: Float32Array | number[]; dims: number[] }>;

export class TransformersEmbedder implements Embedder {
  private extractor: Promise<FeatureExtractor> | null = null;

  constructor(
    private readonly modelId: string = DEFAULT_MODEL_ID,
    private readonly cacheDir: string = process.env.HF_CACHE_DIR ?? '.cache/hf',
  ) {}

  private load(): Promise<FeatureExtractor> {
    if (!this.extractor) {
      env.cacheDir = this.cacheDir;
      this.extractor = pipeline('feature-extraction', this.modelId, {
        dtype: 'q8',
      }) as unknown as Promise<FeatureExtractor>;
    }
    return this.extractor;
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const extract = await this.load();
    const prefix = /e5/i.test(this.modelId) ? 'query: ' : '';
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
      const batch = texts.slice(i, i + BATCH_SIZE).map((t) => prefix + t);
      const res = await extract(batch, { pooling: 'mean', normalize: true });
      const dim = res.dims[res.dims.length - 1];
      const data = Float32Array.from(res.data as ArrayLike<number>);
      for (let j = 0; j < batch.length; j++) {
        out.push(data.slice(j * dim, (j + 1) * dim));
      }
    }
    return out;
  }
}
