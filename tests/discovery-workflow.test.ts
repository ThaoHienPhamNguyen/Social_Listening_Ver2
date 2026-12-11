import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

describe('.github/workflows/discovery-ingestion.yml', () => {
  const doc = load(readFileSync('.github/workflows/discovery-ingestion.yml', 'utf8')) as any;

  // Apify (deep-crawl + its downstream aggregate-engagement) is paused while
  // the Apify account has no credit — see
  // docs/superpowers/specs/2026-12-11-pause-apify.md for how to restore it.
  it('defines the three non-Apify jobs only', () => {
    expect(Object.keys(doc.jobs)).toEqual(['discovery-ingest', 'rank-and-select', 'summarize-topics']);
  });

  it('does not pass APIFY_TOKEN to any job while Apify is paused', () => {
    expect(JSON.stringify(doc.jobs)).not.toContain('APIFY_TOKEN');
  });

  it('gates rank-and-select on discovery-ingest via needs', () => {
    expect(doc['jobs']['rank-and-select']['needs']).toEqual(['discovery-ingest']);
  });

  it('runs rank-and-select even if discovery-ingest failed, as long as it was not cancelled', () => {
    expect(doc['jobs']['rank-and-select']['if']).toBe('${{ !cancelled() }}');
  });

  it('schedules 3 runs per day via cron, same cadence as RSS ingestion', () => {
    const schedule = doc.on.schedule;
    expect(schedule).toHaveLength(1);
    expect(schedule[0].cron.split(' ')[1].split(',')).toHaveLength(3);
  });

  it('passes OPENAI_API_KEY through to the discovery-ingest job for LLM category classification', () => {
    const step = doc['jobs']['discovery-ingest']['steps'].find((s: any) => s.run === 'npm run discover');
    expect(step?.env?.OPENAI_API_KEY).toBe('${{ secrets.OPENAI_API_KEY }}');
  });

  it('gates summarize-topics on rank-and-select via needs', () => {
    expect(doc['jobs']['summarize-topics']['needs']).toEqual(['rank-and-select']);
  });

  it('runs summarize-topics even if an earlier job failed, as long as it was not cancelled', () => {
    expect(doc['jobs']['summarize-topics']['if']).toBe('${{ !cancelled() }}');
  });

  it('passes OPENAI_API_KEY through to summarize-topics', () => {
    const step = doc['jobs']['summarize-topics']['steps'].find((s: any) => s.run === 'npm run summarize-topics');
    expect(step?.env?.OPENAI_API_KEY).toBe('${{ secrets.OPENAI_API_KEY }}');
  });

  it('caches the Hugging Face model dir before running discover', () => {
    const steps = doc.jobs['discovery-ingest'].steps;
    const cacheIdx = steps.findIndex((s: any) => String(s.uses ?? '').startsWith('actions/cache@v4'));
    const discoverIdx = steps.findIndex((s: any) => s.run === 'npm run discover');
    expect(cacheIdx).toBeGreaterThan(-1);
    expect(cacheIdx).toBeLessThan(discoverIdx);
    expect(steps[cacheIdx].with.path).toBe('.cache/hf');
    expect(steps[cacheIdx].with.key).toBe("hf-${{ hashFiles('src/lib/keyword-quality/config.ts') }}");
  });

  it('passes the KEYWORD_PIPELINE repository variable and HF_CACHE_DIR to discover', () => {
    const step = doc.jobs['discovery-ingest'].steps.find((s: any) => s.run === 'npm run discover');
    expect(step?.env?.KEYWORD_PIPELINE).toBe('${{ vars.KEYWORD_PIPELINE }}');
    expect(step?.env?.HF_CACHE_DIR).toBe('.cache/hf');
  });
});
