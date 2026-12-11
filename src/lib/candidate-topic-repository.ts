import type { SupabaseClient } from '@supabase/supabase-js';
import type { CandidateTopic } from '../types';

export interface CandidateTopicRepository {
  // No production caller uses this (discovery-ingest.ts calls upsertCandidates
  // below) — kept for FakeCandidateTopicRepository's internal use and its own
  // test. Unlike upsertCandidates, nothing here omits growth_rate/is_shortlisted
  // from the payload, so a future caller that upserts a single row this way
  // would reintroduce the same-day overwrite bug discovery-ingest.ts's row
  // construction was specifically built to avoid — prefer upsertCandidates.
  upsertCandidate(candidate: Partial<CandidateTopic>): Promise<{ error: string | null }>;
  upsertCandidates(candidates: Partial<CandidateTopic>[]): Promise<{ error: string | null; count: number }>;
  getTodayCandidates(date: string): Promise<CandidateTopic[]>;
  getRecentMetrics(
    source: string,
    keyword: string,
    sinceDate: string,
    beforeDate: string
  ): Promise<number[]>;
  // Distinct keywords for a source in [sinceDate, beforeDate), highest
  // metric_value first (capped at 5000) - used to keep canonical keyword
  // names stable across runs.
  getRecentKeywords(source: string, sinceDate: string, beforeDate: string): Promise<string[]>;
  updateGrowthRate(id: string, growthRate: number): Promise<{ error: string | null }>;
  markShortlisted(ids: string[]): Promise<{ error: string | null }>;
  // rank-and-select runs 3x/day; without this, is_shortlisted only ever gets
  // set true and never cleared, so a keyword that won an earlier run's top-N
  // today but misses this run's stays flagged — accumulating well past
  // topPerSource per source/day. Called once per run, before recomputing the
  // shortlist, so each run reflects only its own top-N.
  resetShortlisted(date: string): Promise<{ error: string | null }>;
  // Every is_shortlisted candidate_topics row for the given date, regardless
  // of source — used by summarize-topics.ts, which filters to rss/threads
  // itself (this repository has no opinion on which sources get summarized).
  getShortlistedCandidates(date: string): Promise<CandidateTopic[]>;
  updateSummary(id: string, summary: string): Promise<{ error: string | null }>;
}

export class SupabaseCandidateTopicRepository implements CandidateTopicRepository {
  constructor(private client: SupabaseClient) {}

  async upsertCandidate(candidate: Partial<CandidateTopic>) {
    const { error } = await this.client
      .from('candidate_topics')
      .upsert(candidate, { onConflict: 'source,keyword,date' });
    return { error: error?.message ?? null };
  }

  // One upsert statement for the whole batch instead of one round trip per
  // candidate — this is what actually bounds discovery-ingest's write cost
  // now that each source is capped to ~200 candidates (see aggregate-*-keywords.ts).
  async upsertCandidates(candidates: Partial<CandidateTopic>[]) {
    if (candidates.length === 0) return { error: null, count: 0 };
    const { error } = await this.client
      .from('candidate_topics')
      .upsert(candidates, { onConflict: 'source,keyword,date' });
    return { error: error?.message ?? null, count: error ? 0 : candidates.length };
  }

  async getTodayCandidates(date: string) {
    // Supabase-hosted PostgREST applies a project-level "Max rows" cap
    // (commonly 1000 by default) that silently truncates unbounded reads.
    // 5000 is a generous safety net, not a tuned value. Ordering by
    // metric_value descending means that if the cap is ever hit, the
    // highest-signal candidates survive, best serving rankAndSelect's
    // downstream top-N selection.
    const { data, error } = await this.client
      .from('candidate_topics')
      .select('*')
      .eq('date', date)
      .order('metric_value', { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);
    return (data ?? []) as CandidateTopic[];
  }

  async getRecentMetrics(source: string, keyword: string, sinceDate: string, beforeDate: string) {
    const { data, error } = await this.client
      .from('candidate_topics')
      .select('metric_value')
      .eq('source', source)
      .eq('keyword', keyword)
      .gte('date', sinceDate)
      .lt('date', beforeDate);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => row.metric_value as number);
  }

  async getRecentKeywords(source: string, sinceDate: string, beforeDate: string) {
    const { data, error } = await this.client
      .from('candidate_topics')
      .select('keyword')
      .eq('source', source)
      .gte('date', sinceDate)
      .lt('date', beforeDate)
      .order('metric_value', { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);
    return [...new Set((data ?? []).map((row) => row.keyword as string))];
  }

  async updateGrowthRate(id: string, growthRate: number) {
    const { error } = await this.client
      .from('candidate_topics')
      .update({ growth_rate: growthRate })
      .eq('id', id);
    return { error: error?.message ?? null };
  }

  async markShortlisted(ids: string[]) {
    const { error } = await this.client
      .from('candidate_topics')
      .update({ is_shortlisted: true })
      .in('id', ids);
    return { error: error?.message ?? null };
  }

  async resetShortlisted(date: string) {
    const { error } = await this.client
      .from('candidate_topics')
      .update({ is_shortlisted: false })
      .eq('date', date)
      .eq('is_shortlisted', true);
    return { error: error?.message ?? null };
  }

  async getShortlistedCandidates(date: string) {
    const { data, error } = await this.client
      .from('candidate_topics')
      .select('*')
      .eq('date', date)
      .eq('is_shortlisted', true)
      .limit(5000);
    if (error) throw new Error(error.message);
    return (data ?? []) as CandidateTopic[];
  }

  async updateSummary(id: string, summary: string) {
    const { error } = await this.client
      .from('candidate_topics')
      .update({ summary })
      .eq('id', id);
    return { error: error?.message ?? null };
  }
}
