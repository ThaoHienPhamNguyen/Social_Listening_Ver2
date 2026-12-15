import type { TopicExtractor } from '../topic-extractor.js';
import { extractKeywords } from '../keyword-extractor.js';
import { loadLexicon, type Lexicon } from './lexicon.js';
import { segment } from './segmenter.js';
import { generateCandidatesForTexts, isTopicPhrase } from './candidates.js';
import { TransformersEmbedder, type Embedder } from './embedder.js';
import { selectKeywords } from './select.js';
import { canonicalize } from './canonicalize.js';
import { groupEvents, type EventGroup } from './group-events.js';
import { eventLabelFromTexts } from './event-label.js';
import { buildAnchors } from './name-anchors.js';
import { MAX_TOPICS_PER_TEXT } from './config.js';
import { decodeHtmlEntities } from '../decode-html-entities.js';

export type PipelineTier = 'full' | 'dictionary-only' | 'legacy-regex';

export interface KeywordPipelineDeps {
  lexicon?: Lexicon | (() => Lexicon);
  embedder?: Embedder;
  ai?: TopicExtractor;
  recentKeywords?: (source: string) => Promise<string[]>;
  aiChunkSize?: number;
  /** Selected keywords matching this are dropped before grouping/canonicalizing. */
  ignoreKeyword?: (keyword: string) => boolean;
}

const EVENT_LABEL_MIN_HISTORY_SYLLABLES = 4;

const errMsg =(e: unknown): string => (e instanceof Error ? e.message : String(e));

export function isLocalPipelineEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.KEYWORD_PIPELINE === 'local';
}

function rankDictionaryOnly(texts: string[], candidatesPerText: string[][], lexicon: Lexicon): string[][] {
  return texts.map((text, i) => {
    const entities = new Set(
      segment(text, lexicon)
        .flat()
        .filter((t) => t.isEntity)
        .map((t) => t.text.toLowerCase()),
    );
    const words = (c: string) => c.split(/\s+/).length;
    return candidatesPerText[i]
      .map((c, idx) => ({ c, idx }))
      .sort(
        (a, b) =>
          Number(entities.has(b.c)) - Number(entities.has(a.c)) ||
          Number(/\d/.test(b.c)) - Number(/\d/.test(a.c)) ||
          words(b.c) - words(a.c) ||
          a.idx - b.idx,
      )
      .slice(0, MAX_TOPICS_PER_TEXT)
      .map((x) => x.c);
  });
}

export class KeywordPipeline {
  readonly degradations: string[] = [];
  /** Event groups of the last run(); null unless that run used the full tier. */
  lastEventGroups: { source: string; groups: EventGroup[] } | null = null;
  private embedder?: Embedder;
  private aiDisabled = false;

  constructor(private readonly deps: KeywordPipelineDeps = {}) {
    this.embedder = deps.embedder;
  }

  private getEmbedder(): Embedder {
    return (this.embedder ??= new TransformersEmbedder());
  }

  private async aiPhrases(source: string, texts: string[]): Promise<string[][]> {
    const out: string[][] = texts.map(() => []);
    const ai = this.deps.ai;
    if (!ai) return out;
    const size = this.deps.aiChunkSize ?? 20;
    for (let i = 0; i < texts.length; i += size) {
      if (this.aiDisabled) break;
      try {
        const chunk = texts.slice(i, i + size);
        const res = await ai.extractTopics(chunk);
        // Clamp to the chunk: an over-long reply must not spill into the next texts.
        for (let j = 0; j < Math.min(res.length, chunk.length); j++) {
          if (Array.isArray(res[j])) out[i + j] = res[j];
        }
      } catch (e) {
        this.aiDisabled = true;
        console.log(`::warning::AI topic extraction failed for ${source}; continuing without AI: ${errMsg(e)}`);
      }
    }
    return out;
  }

  async run(source: string, rawTexts: string[]): Promise<{ topicsPerText: string[][]; tier: PipelineTier }> {
    // Stored titles can still hold entities from double-encoded feeds ("&apos;").
    const texts = rawTexts.map(decodeHtmlEntities);
    this.lastEventGroups = null;
    if (texts.length === 0) {
      this.lastEventGroups = { source, groups: [] };
      return { topicsPerText: [], tier: 'full' };
    }

    let lexicon: Lexicon;
    let candidates: string[][];
    try {
      const lx = this.deps.lexicon;
      lexicon = typeof lx === 'function' ? lx() : (lx ?? loadLexicon());
      candidates = generateCandidatesForTexts(texts, lexicon);
    } catch (e) {
      const msg = `${source}: lexicon unavailable, using legacy regex (${errMsg(e)})`;
      this.degradations.push(msg);
      console.error(msg);
      return { topicsPerText: texts.map((t) => extractKeywords(t)), tier: 'legacy-regex' };
    }

    // Spec anti-goal: run() must never reject. Anything unexpected past the
    // lexicon step (including a failure inside the dictionary-only tier itself)
    // drops to the legacy regex, recorded as a degradation.
    try {
      return await this.runLocal(source, texts, lexicon, candidates);
    } catch (e) {
      const msg = `${source}: local keyword pipeline failed, using legacy regex (${errMsg(e)})`;
      this.degradations.push(msg);
      console.error(msg);
      return { topicsPerText: texts.map((t) => extractKeywords(t)), tier: 'legacy-regex' };
    }
  }

  private async runLocal(
    source: string,
    texts: string[],
    lexicon: Lexicon,
    candidates: string[][],
  ): Promise<{ topicsPerText: string[][]; tier: PipelineTier }> {
    const aiTopics = await this.aiPhrases(source, texts);
    const merged = candidates.map((c, i) => [...new Set([...c, ...aiTopics[i]])]);

    try {
      const embedder = this.getEmbedder();
      const selectedAll = await selectKeywords(texts, merged, embedder);
      const ignore = this.deps.ignoreKeyword;
      const selected = ignore ? selectedAll.map((ks) => ks.filter((k) => !ignore(k))) : selectedAll;
      const isNameLike = (k: string, members: number[]): boolean =>
        /\d/.test(k) ||
        members.some((m) => segment(texts[m], lexicon).some((clause) => clause.some((t) => t.isEntity && t.text === k)));
      const labelFromMembers = (members: number[]): string | null =>
        eventLabelFromTexts(members.map((m) => texts[m]), lexicon);
      const grouped = await groupEvents(texts, selected, embedder, {
        isNameLike,
        labelFromMembers,
        anchorsPerText: buildAnchors(texts),
      });
      let existing: string[] = [];
      try {
        existing = (await this.deps.recentKeywords?.(source)) ?? [];
      } catch (e) {
        console.error(`${source}: recentKeywords lookup failed, canonicalizing without history: ${errMsg(e)}`);
      }
      // History hygiene: only reuse stored names that are in this run's candidate
      // pool (generated candidates + AI phrases), so legacy-regex fragments in
      // history ("hóa việt") can never become a group's name. Event labels are
      // built from titles and are never in the pool, so a stored name shaped
      // like one (4+ syllables, or "subject: phrase") is kept too; otherwise an
      // event's name would flip from day to day. Legacy fragments are 2 syllables.
      const pool = new Set(merged.flat());
      // Stored names must also pass today's fragment filters: names written
      // before a filter existed ("6 triệu tỷ đồng", 2026-12-15) would otherwise
      // keep pulling new, clean keywords back onto themselves.
      const passesFilters = (k: string): boolean => isTopicPhrase(k.split(': ').pop()!, lexicon);
      const reusable = (k: string): boolean =>
        (pool.has(k) || k.split(/\s+/).length >= EVENT_LABEL_MIN_HISTORY_SYLLABLES || k.includes(': ')) &&
        passesFilters(k);
      const topicsPerText = await canonicalize(grouped.topicsPerText, existing.filter(reusable), embedder);
      this.lastEventGroups = { source, groups: grouped.groups };
      return { topicsPerText, tier: 'full' };
    } catch (e) {
      const msg = `${source}: embedder unavailable, using dictionary-only keywords (${errMsg(e)})`;
      this.degradations.push(msg);
      console.error(msg);
      return { topicsPerText: rankDictionaryOnly(texts, candidates, lexicon), tier: 'dictionary-only' };
    }
  }
}
