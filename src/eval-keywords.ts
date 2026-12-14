import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getRequiredEnv } from './lib/env';
import { SupabaseArticleRepository } from './lib/article-repository';
import { extractKeywords, STOP_WORDS } from './lib/keyword-extractor';
import { KeywordPipeline } from './lib/keyword-quality/pipeline';
import { loadLexicon, type Lexicon } from './lib/keyword-quality/lexicon';
import { segment } from './lib/keyword-quality/segmenter';

// Usage: npm run eval-keywords -- 2026-10-28 2026-11-12
// Offline quality report: legacy regex vs stored AI keywords vs the local pipeline
// (no AI, no canonicalization history). Needs SUPABASE_URL + SUPABASE_SERVICE_KEY.

const SAMPLE_SIZE = 30;
const TOP_N = 20;
const OUT_DIR = 'eval-output';

const TAIL_WORDS = new Set([...STOP_WORDS, 'được', 'ở', 'còn', 'đạt', 'sau', 'gần', 'đến', 'ngày']);
/** Clause-tail heuristic: phrase ends in a digit or a function word (truncated / clause-like). */
function endsInTail(keyword: string): boolean {
  const last = norm(keyword).split(' ').pop() ?? '';
  return /\d$/.test(last) || TAIL_WORDS.has(last);
}
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const cell = (s: string) => s.replace(/\|/g, '\\|');

function topByArticleCount(perTitle: string[][], n: number): { keyword: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const kws of perTitle) for (const k of new Set(kws.map(norm))) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts.entries()]
    .map(([keyword, count]) => ({ keyword, count }))
    .sort((a, b) => b.count - a.count || a.keyword.localeCompare(b.keyword))
    .slice(0, n);
}

/** Syllable-level token streams of a title, one entry per segmented token. */
function tokenSyllables(title: string, lexicon: Lexicon): string[][] {
  return segment(title, lexicon).flatMap((clause) => clause.map((t) => norm(t.text).split(' ')));
}

/** 'fragment' = in the titles it came from, fewer than half of its occurrences have both
 *  ends on token boundaries; 'unmatched' = not found verbatim in any title (e.g. a
 *  canonicalized form). */
function classify(keyword: string, titles: string[], lexicon: Lexicon): 'ok' | 'fragment' | 'unmatched' {
  const kw = norm(keyword).split(' ');
  let aligned = 0;
  let total = 0;
  for (const title of titles) {
    const flat: { syl: string; start: boolean; end: boolean }[] = [];
    for (const tok of tokenSyllables(title, lexicon)) {
      tok.forEach((syl, i) => flat.push({ syl, start: i === 0, end: i === tok.length - 1 }));
    }
    for (let i = 0; i + kw.length <= flat.length; i++) {
      if (!kw.every((s, j) => flat[i + j].syl === s)) continue;
      total++;
      if (flat[i].start && flat[i + kw.length - 1].end) aligned++;
    }
  }
  if (total === 0) return 'unmatched';
  return aligned * 2 < total ? 'fragment' : 'ok';
}

function fragmentRate(
  top: { keyword: string }[],
  perTitle: string[][],
  titles: string[],
  lexicon: Lexicon,
): { rate: string; fragments: string[] } {
  let frag = 0;
  let judged = 0;
  const fragments: string[] = [];
  for (const { keyword } of top) {
    const sources = titles.filter((_, i) => perTitle[i].map(norm).includes(keyword));
    const c = classify(keyword, sources, lexicon);
    if (c === 'unmatched') continue;
    judged++;
    if (c === 'fragment') {
      frag++;
      fragments.push(keyword);
    }
  }
  const pct = judged ? ((frag / judged) * 100).toFixed(0) : '0';
  return { rate: `${frag}/${judged} (${pct}%)`, fragments };
}

async function evalDate(date: string, repo: SupabaseArticleRepository, client: SupabaseClient) {
  const articles = await repo.getTitlesForDate(date);
  const titles = articles.map((a) => a.title);
  if (titles.length === 0) {
    console.log(`${date}: no articles, skipping`);
    return;
  }

  const stored = new Map<string, string[]>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client
      .from('topic_article_data')
      .select('article_title, keyword')
      .eq('source', 'rss')
      .eq('date', date)
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      const list = stored.get(r.article_title as string) ?? [];
      list.push(r.keyword as string);
      stored.set(r.article_title as string, list);
    }
    if ((data?.length ?? 0) < 1000 || from >= 4000) break;
  }

  const lexicon = loadLexicon();
  const legacy = titles.map((t) => extractKeywords(t));
  const pipeline = new KeywordPipeline({ recentKeywords: async () => [] });
  const t0 = Date.now();
  const { topicsPerText: fresh, tier } = await pipeline.run('rss', titles);
  const wallMs = Date.now() - t0;

  // Deterministic sample: evenly spaced titles.
  const n = Math.min(SAMPLE_SIZE, titles.length);
  const sample = Array.from({ length: n }, (_, i) => Math.floor((i * titles.length) / n));

  const topLegacy = topByArticleCount(legacy, TOP_N);
  const topNew = topByArticleCount(fresh, TOP_N);
  const fragLegacy = fragmentRate(topLegacy, legacy, titles, lexicon);
  const fragNew = fragmentRate(topNew, fresh, titles, lexicon);
  const distinct = (pt: string[][]) => new Set(pt.flat().map(norm)).size;

  const lines: string[] = [];
  lines.push(`# Keyword evaluation ${date}`, '', `${titles.length} titles; pipeline tier: ${tier}; no AI, no canonicalization history.`, '');
  lines.push(`## (a) Side-by-side, ${sample.length} sampled titles`, '', '| Title | Legacy | Stored AI | New pipeline |', '|---|---|---|---|');
  for (const i of sample) {
    const ai = stored.get(titles[i]);
    lines.push(`| ${cell(titles[i])} | ${cell(legacy[i].join(', ') || '—')} | ${cell(ai?.join(', ') || '—')} | ${cell(fresh[i].join(', ') || '—')} |`);
  }
  lines.push('', `## (b) Top ${TOP_N} keywords by article count`, '', '| # | Legacy | n | New | n |', '|---|---|---|---|---|');
  for (let i = 0; i < TOP_N; i++) {
    const l = topLegacy[i];
    const n = topNew[i];
    lines.push(`| ${i + 1} | ${l ? cell(l.keyword) : ''} | ${l?.count ?? ''} | ${n ? cell(n.keyword) : ''} | ${n?.count ?? ''} |`);
  }
  lines.push('', '## (c) Metrics', '', '| Metric | Legacy | New |', '|---|---|---|');
  lines.push(`| Boundary-alignment heuristic, top ${TOP_N} (not a quality score) | ${fragLegacy.rate} | ${fragNew.rate} |`);
  lines.push(`| Phrases ending in a digit or function word, top ${TOP_N} | ${topLegacy.filter((k) => endsInTail(k.keyword)).length}/${topLegacy.length} | ${topNew.filter((k) => endsInTail(k.keyword)).length}/${topNew.length} |`);
  lines.push(`| Distinct keywords | ${distinct(legacy)} | ${distinct(fresh)} |`);
  lines.push(`| Wall time | n/a | ${(wallMs / 1000).toFixed(1)}s |`);
  lines.push('', '_Caveat: the boundary-alignment heuristic only checks that a keyword starts/ends on lexicon token boundaries in its source titles. It does not detect truncated or clause-like phrases (e.g. "lợi nhuận sau 9"), and can misflag valid ones. Read the clause-tail row and the top-20 table instead._', '', `Boundary misalignments, legacy: ${fragLegacy.fragments.join(', ') || '—'}`, '', `Boundary misalignments, new: ${fragNew.fragments.join(', ') || '—'}`, '');

  lines.push('## (d) Event groups', '');
  const allGroups = pipeline.lastEventGroups?.groups ?? [];
  const bigGroups = allGroups.filter((g) => g.members.length >= 3).sort((a, b) => b.members.length - a.members.length);
  const pairGroups = allGroups.filter((g) => g.members.length === 2);
  lines.push(`Total groups: ${allGroups.length} (${bigGroups.length} with 3+ members, ${pairGroups.length} pairs)`, '');
  if (bigGroups.length === 0) lines.push('_No groups with 3+ members._', '');
  for (const g of bigGroups) {
    lines.push(`### ${g.label} (${g.members.length} articles)`, '');
    for (const m of g.members.slice(0, 8)) lines.push(`- ${titles[m]}`);
    lines.push('');
  }
  if (pairGroups.length > 0) {
    lines.push('### 2-member groups', '');
    for (const g of pairGroups) lines.push(`- **${g.label}**: ${g.members.map((m) => titles[m]).join(' | ')}`);
    lines.push('');
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const file = `${OUT_DIR}/keywords-${date}.md`;
  writeFileSync(file, lines.join('\n'));
  console.log(`${date}: wrote ${file} (fragment ${fragLegacy.rate} -> ${fragNew.rate}, tier ${tier}, ${(wallMs / 1000).toFixed(1)}s)`);
}

async function main() {
  const dates = process.argv.slice(2);
  if (dates.length === 0 || dates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
    throw new Error('Usage: npm run eval-keywords -- <YYYY-MM-DD> [<YYYY-MM-DD> ...]');
  }
  const client = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_KEY'));
  const repo = new SupabaseArticleRepository(client);
  for (const date of dates) await evalDate(date, repo, client);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
