import { ANCHOR_EXTRA_THRESHOLD, EVENT_THRESHOLD } from './config.js';
import { cosine, type Embedder } from './embedder.js';

export interface EventGroup {
  label: string;
  members: number[];
}

export interface GroupEventsOptions {
  threshold?: number;
  isNameLike?: (keyword: string, memberIndices: number[]) => boolean;
  // Builds a label from the member texts themselves (event-label.ts); when it
  // returns null the label falls back to choosing among selected keywords.
  labelFromMembers?: (memberIndices: number[]) => string | null;
  // Proper names per text (name-anchors.ts). Two similar texts sharing one
  // link even without a shared selected keyword (user decision 2026-12-14).
  anchorsPerText?: string[][];
}

export async function groupEvents(
  texts: string[],
  topicsPerText: string[][],
  embedder: Embedder,
  opts: GroupEventsOptions = {},
): Promise<{ topicsPerText: string[][]; groups: EventGroup[] }> {
  const threshold = opts.threshold ?? EVENT_THRESHOLD;
  const anchorThreshold = threshold + ANCHOR_EXTRA_THRESHOLD;
  const isNameLike = opts.isNameLike ?? ((k: string) => /\d/.test(k));

  const withTopics = topicsPerText.filter((t) => t.length > 0).length;
  if (withTopics < 2) return { topicsPerText, groups: [] };

  const vectors = await embedder.embed(texts);
  const sets = topicsPerText.map((t) => new Set(t));
  // Misaligned anchors would link the wrong texts; ignore them entirely.
  const anchors =
    opts.anchorsPerText?.length === texts.length ? opts.anchorsPerText.map((a) => new Set(a)) : undefined;

  const parent = texts.map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };

  for (let i = 0; i < texts.length; i++) {
    if (sets[i].size === 0) continue;
    for (let j = i + 1; j < texts.length; j++) {
      if (sets[j].size === 0) continue;
      let shares = false;
      for (const k of sets[i]) {
        if (sets[j].has(k)) {
          shares = true;
          break;
        }
      }
      let anchored = false;
      if (!shares && anchors) {
        for (const a of anchors[i]) {
          if (anchors[j].has(a)) {
            anchored = true;
            break;
          }
        }
      }
      if (!shares && !anchored) continue;
      // An anchor-only link (no shared keyword) needs a higher similarity.
      if (cosine(vectors[i], vectors[j]) >= (shares ? threshold : anchorThreshold)) {
        parent[find(i)] = find(j);
      }
    }
  }

  const components = new Map<number, number[]>();
  for (let i = 0; i < texts.length; i++) {
    const r = find(i);
    const list = components.get(r);
    if (list) list.push(i);
    else components.set(r, [i]);
  }

  const out = topicsPerText.map((t) => [...t]);
  const groups: EventGroup[] = [];

  for (const members of components.values()) {
    if (members.length < 2) continue;
    // count (each text once per keyword); Map insertion order = first appearance
    const counts = new Map<string, number>();
    for (const m of members) {
      for (const k of sets[m]) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let label: string | null = null;
    let best = { count: 0, name: false, len: 0 };
    for (const [k, count] of counts) {
      const name = isNameLike(k, members);
      const better =
        label === null ||
        count > best.count ||
        (count === best.count && (name !== best.name ? name : k.length < best.len));
      if (better) {
        label = k;
        best = { count, name, len: k.length };
      }
    }
    label = opts.labelFromMembers?.(members) ?? label;
    if (label === null) continue;
    for (const m of members) out[m] = [label];
    groups.push({ label, members });
  }

  groups.sort((a, b) => a.members[0] - b.members[0]);
  return { topicsPerText: out, groups };
}
