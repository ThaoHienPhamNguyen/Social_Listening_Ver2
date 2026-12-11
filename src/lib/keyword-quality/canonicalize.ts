import { cosine, type Embedder } from './embedder.js';
import { MERGE_THRESHOLD } from './config.js';

/**
 * Groups near-identical keywords across texts into one canonical keyword per
 * group. A group that matches a previously stored keyword (cosine >= threshold)
 * takes that exact stored string, so names stay stable across runs/days;
 * otherwise it takes the variant present in the most texts (ties: shorter).
 * Output is aligned with `topicsPerText` and deduped per text.
 */
export async function canonicalize(
  topicsPerText: string[][],
  existingKeywords: string[],
  embedder: Embedder,
  mergeThreshold: number = MERGE_THRESHOLD,
): Promise<string[][]> {
  const freq = new Map<string, number>();
  for (const topics of topicsPerText) {
    for (const k of new Set(topics)) freq.set(k, (freq.get(k) ?? 0) + 1);
  }
  if (freq.size === 0) return topicsPerText.map(() => []);

  const keywords = [...freq.keys()].sort(
    (a, b) => freq.get(b)! - freq.get(a)! || a.length - b.length,
  );
  const vectors = await embedder.embed(keywords);
  const vecOf = new Map(keywords.map((k, i) => [k, vectors[i]]));

  const groups: { rep: string; members: string[] }[] = [];
  for (const k of keywords) {
    const group = groups.find(
      (g) => cosine(vecOf.get(g.rep)!, vecOf.get(k)!) >= mergeThreshold,
    );
    if (group) group.members.push(k);
    else groups.push({ rep: k, members: [k] });
  }

  const existing = [...new Set(existingKeywords)];
  const existingVecs = existing.length > 0 ? await embedder.embed(existing) : [];

  const canonicalOf = new Map<string, string>();
  for (const g of groups) {
    let best = g.rep;
    let bestSim = -Infinity;
    for (let i = 0; i < existing.length; i++) {
      for (const m of g.members) {
        const sim = cosine(vecOf.get(m)!, existingVecs[i]);
        if (sim >= mergeThreshold && sim > bestSim) {
          bestSim = sim;
          best = existing[i];
        }
      }
    }
    for (const m of g.members) canonicalOf.set(m, best);
  }

  return topicsPerText.map((topics) => [
    ...new Set(topics.map((t) => canonicalOf.get(t)!)),
  ]);
}
