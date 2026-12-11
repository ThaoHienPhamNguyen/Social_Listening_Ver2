import { cosine, type Embedder } from './embedder.js';
import { MAX_TOPICS_PER_TEXT, MIN_SCORE, MMR_LAMBDA } from './config.js';

export interface SelectOptions {
  maxPerText: number;
  minScore: number;
  mmrLambda: number;
}

export async function selectKeywords(
  texts: string[],
  candidatesPerText: string[][],
  embedder: Embedder,
  opts: Partial<SelectOptions> = {},
): Promise<string[][]> {
  const { maxPerText, minScore, mmrLambda }: SelectOptions = {
    maxPerText: MAX_TOPICS_PER_TEXT,
    minScore: MIN_SCORE,
    mmrLambda: MMR_LAMBDA,
    ...opts,
  };

  const unique = [...new Set(candidatesPerText.flat())];
  if (unique.length === 0) return texts.map(() => []);

  const textVecs = await embedder.embed(texts);
  const candVecs = await embedder.embed(unique);
  const vecOf = new Map(unique.map((c, i) => [c, candVecs[i]]));

  return texts.map((_, i) => {
    const cands = [...new Set(candidatesPerText[i] ?? [])];
    const sims = new Map(cands.map((c) => [c, cosine(vecOf.get(c)!, textVecs[i])]));
    const remaining = cands.filter((c) => sims.get(c)! >= minScore);
    const selected: string[] = [];
    while (selected.length < maxPerText && remaining.length > 0) {
      let bestIdx = 0;
      let bestScore = -Infinity;
      remaining.forEach((c, idx) => {
        const redundancy = selected.length
          ? Math.max(...selected.map((s) => cosine(vecOf.get(c)!, vecOf.get(s)!)))
          : 0;
        const score = mmrLambda * sims.get(c)! - (1 - mmrLambda) * redundancy;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
      });
      selected.push(remaining.splice(bestIdx, 1)[0]);
    }
    return selected;
  });
}
