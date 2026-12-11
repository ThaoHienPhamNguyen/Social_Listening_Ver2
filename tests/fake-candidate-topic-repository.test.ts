import { describe, it, expect } from 'vitest';
import { FakeCandidateTopicRepository } from './fakes/fake-candidate-topic-repository';
import type { CandidateTopic } from '../src/types';

describe('FakeCandidateTopicRepository', () => {
  it('adds a new candidate on upsert', async () => {
    const repo = new FakeCandidateTopicRepository();
    const { error } = await repo.upsertCandidate({
      source: 'google_trends',
      keyword: 'bitcoin',
      date: '2026-08-21',
      metric_value: 100,
      growth_rate: 1.5,
      category_hint: ['tai_chinh'],
    });
    expect(error).toBeNull();
    expect(repo.candidates).toHaveLength(1);
  });

  it('overwrites the existing row for the same source+keyword+date instead of adding a duplicate', async () => {
    const repo = new FakeCandidateTopicRepository();
    await repo.upsertCandidate({ source: 'youtube', keyword: 'x', date: '2026-08-21', metric_value: 10 });
    await repo.upsertCandidate({ source: 'youtube', keyword: 'x', date: '2026-08-21', metric_value: 50 });

    expect(repo.candidates).toHaveLength(1);
    expect(repo.candidates[0].metric_value).toBe(50);
  });

  it('getTodayCandidates returns only rows matching the given date', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      { id: '1', source: 'rss', keyword: 'a', date: '2026-08-21', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: false },
      { id: '2', source: 'rss', keyword: 'b', date: '2026-08-20', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: false }
    );
    const today = await repo.getTodayCandidates('2026-08-21');
    expect(today.map((c) => c.id)).toEqual(['1']);
  });

  it('getRecentMetrics returns metric_value for the source+keyword within the date range', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      { id: '1', source: 'youtube', keyword: 'a', date: '2026-08-19', metric_value: 10, growth_rate: null, category_hint: [], is_shortlisted: false },
      { id: '2', source: 'youtube', keyword: 'a', date: '2026-08-21', metric_value: 99, growth_rate: null, category_hint: [], is_shortlisted: false },
      { id: '3', source: 'rss', keyword: 'a', date: '2026-08-19', metric_value: 5, growth_rate: null, category_hint: [], is_shortlisted: false }
    );
    const recent = await repo.getRecentMetrics('youtube', 'a', '2026-08-14', '2026-08-21');
    expect(recent).toEqual([10]);
  });

  it('updateGrowthRate sets the growth_rate on the matching row', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push({ id: '1', source: 'youtube', keyword: 'a', date: '2026-08-21', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: false });
    await repo.updateGrowthRate('1', 3.2);
    expect(repo.candidates[0].growth_rate).toBe(3.2);
  });

  it('markShortlisted sets is_shortlisted true for every given id', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      { id: '1', source: 'youtube', keyword: 'a', date: '2026-08-21', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: false },
      { id: '2', source: 'youtube', keyword: 'b', date: '2026-08-21', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: false }
    );
    await repo.markShortlisted(['1']);
    expect(repo.candidates[0].is_shortlisted).toBe(true);
    expect(repo.candidates[1].is_shortlisted).toBe(false);
  });

  it('resetShortlisted sets is_shortlisted false for every row on the given date, leaving other dates untouched', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      { id: '1', source: 'youtube', keyword: 'a', date: '2026-08-21', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: true },
      { id: '2', source: 'youtube', keyword: 'b', date: '2026-08-20', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: true }
    );
    await repo.resetShortlisted('2026-08-21');
    expect(repo.candidates[0].is_shortlisted).toBe(false);
    expect(repo.candidates[1].is_shortlisted).toBe(true);
  });

  it('upsertCandidates adds every candidate in the batch in one call', async () => {
    const repo = new FakeCandidateTopicRepository();
    const { error, count } = await repo.upsertCandidates([
      { source: 'youtube', keyword: 'a', date: '2026-08-21', metric_value: 1 },
      { source: 'youtube', keyword: 'b', date: '2026-08-21', metric_value: 2 },
    ]);
    expect(error).toBeNull();
    expect(count).toBe(2);
    expect(repo.candidates).toHaveLength(2);
  });

  it('upsertCandidates overwrites existing rows for the same source+keyword+date, same as upsertCandidate', async () => {
    const repo = new FakeCandidateTopicRepository();
    await repo.upsertCandidate({ source: 'rss', keyword: 'x', date: '2026-08-21', metric_value: 10 });
    await repo.upsertCandidates([{ source: 'rss', keyword: 'x', date: '2026-08-21', metric_value: 99 }]);

    expect(repo.candidates).toHaveLength(1);
    expect(repo.candidates[0].metric_value).toBe(99);
  });

  it('upsertCandidates returns the configured error and adds nothing when upsertCandidatesError is set', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.upsertCandidatesError = 'simulated batch failure';

    const { error, count } = await repo.upsertCandidates([
      { source: 'rss', keyword: 'x', date: '2026-08-21', metric_value: 1 },
    ]);

    expect(error).toBe('simulated batch failure');
    expect(count).toBe(0);
    expect(repo.candidates).toHaveLength(0);
  });

  it('getShortlistedCandidates returns only is_shortlisted rows matching the given date', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push(
      { id: '1', source: 'rss', keyword: 'a', date: '2026-10-04', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: true },
      { id: '2', source: 'rss', keyword: 'b', date: '2026-10-04', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: false },
      { id: '3', source: 'rss', keyword: 'c', date: '2026-10-03', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: true }
    );
    const result = await repo.getShortlistedCandidates('2026-10-04');
    expect(result.map((c) => c.id)).toEqual(['1']);
  });

  it('updateSummary sets the summary on the matching row', async () => {
    const repo = new FakeCandidateTopicRepository();
    repo.candidates.push({ id: '1', source: 'rss', keyword: 'a', date: '2026-10-04', metric_value: 1, growth_rate: null, category_hint: [], is_shortlisted: true });
    const { error } = await repo.updateSummary('1', 'Tóm tắt test.');
    expect(error).toBeNull();
    expect(repo.candidates[0].summary).toBe('Tóm tắt test.');
  });
  it('getRecentKeywords returns distinct keywords in range for that source only', async () => {
    const repo = new FakeCandidateTopicRepository();
    const row = (id: string, source: CandidateTopic['source'], keyword: string, date: string, metric_value: number) =>
      ({ id, source, keyword, date, metric_value, growth_rate: null, category_hint: [], is_shortlisted: false });
    repo.candidates.push(
      row('1', 'threads', 'a', '2026-08-15', 5),
      row('2', 'threads', 'a', '2026-08-16', 7),
      row('3', 'threads', 'b', '2026-08-17', 9),
      row('4', 'threads', 'old', '2026-08-01', 1),
      row('5', 'threads', 'today', '2026-08-21', 1),
      row('6', 'youtube', 'other', '2026-08-17', 1)
    );
    const kws = await repo.getRecentKeywords('threads', '2026-08-14', '2026-08-21');
    expect(kws).toEqual(['b', 'a']);
  });
});
