import type { CandidateTopicRepository } from '../../src/lib/candidate-topic-repository';
import type { CandidateTopic } from '../../src/types';

export class FakeCandidateTopicRepository implements CandidateTopicRepository {
  public candidates: CandidateTopic[] = [];
  // Set to simulate upsertCandidates failing, e.g. to test discovery-ingest's
  // batch error handling without a real database.
  public upsertCandidatesError: string | null = null;
  // Records the size of each upsertCandidates call, so tests can verify
  // callers actually chunk large batches instead of sending one giant call.
  public upsertCandidatesCallSizes: number[] = [];
  // Records the actual payload of each upsertCandidates call, so tests can
  // inspect which keys each row carries (e.g. to verify batches stay
  // homogeneous with respect to optional fields like growth_rate).
  public upsertCandidatesCallPayloads: Partial<CandidateTopic>[][] = [];

  async upsertCandidate(candidate: Partial<CandidateTopic>) {
    const existing = this.candidates.find(
      (c) => c.source === candidate.source && c.keyword === candidate.keyword && c.date === candidate.date
    );
    if (existing) {
      Object.assign(existing, candidate);
    } else {
      this.candidates.push({
        id: candidate.id ?? crypto.randomUUID(),
        is_shortlisted: false,
        growth_rate: null,
        category_hint: [],
        ...candidate,
      } as CandidateTopic);
    }
    return { error: null };
  }

  async upsertCandidates(candidates: Partial<CandidateTopic>[]) {
    this.upsertCandidatesCallSizes.push(candidates.length);
    this.upsertCandidatesCallPayloads.push(candidates);
    if (this.upsertCandidatesError) {
      return { error: this.upsertCandidatesError, count: 0 };
    }
    for (const candidate of candidates) {
      await this.upsertCandidate(candidate);
    }
    return { error: null, count: candidates.length };
  }

  async getTodayCandidates(date: string) {
    return this.candidates.filter((c) => c.date === date);
  }

  async getRecentMetrics(source: string, keyword: string, sinceDate: string, beforeDate: string) {
    return this.candidates
      .filter(
        (c) => c.source === source && c.keyword === keyword && c.date >= sinceDate && c.date < beforeDate
      )
      .map((c) => c.metric_value);
  }

  async getRecentKeywords(source: string, sinceDate: string, beforeDate: string) {
    return [
      ...new Set(
        this.candidates
          .filter((c) => c.source === source && c.date >= sinceDate && c.date < beforeDate)
          .sort((a, b) => b.metric_value - a.metric_value)
          .map((c) => c.keyword)
      ),
    ];
  }

  async updateGrowthRate(id: string, growthRate: number) {
    const c = this.candidates.find((x) => x.id === id);
    if (c) c.growth_rate = growthRate;
    return { error: null };
  }

  async markShortlisted(ids: string[]) {
    for (const id of ids) {
      const c = this.candidates.find((x) => x.id === id);
      if (c) c.is_shortlisted = true;
    }
    return { error: null };
  }

  async resetShortlisted(date: string) {
    for (const c of this.candidates) {
      if (c.date === date) c.is_shortlisted = false;
    }
    return { error: null };
  }

  async getShortlistedCandidates(date: string) {
    return this.candidates.filter((c) => c.date === date && c.is_shortlisted);
  }

  async updateSummary(id: string, summary: string) {
    const c = this.candidates.find((x) => x.id === id);
    if (c) c.summary = summary;
    return { error: null };
  }
}
