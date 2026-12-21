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

  // Discovery reads the articles RSS ingestion just wrote, so it runs right
  // after every RSS run (2026-12-21: a manual Discovery ran before RSS and
  // missed the day's articles).
  it('runs after every RSS ingestion run, whatever its result', () => {
    expect(doc.on.workflow_run).toEqual({ workflows: ['RSS ingestion'], types: ['completed'] });
    const rss = load(readFileSync('.github/workflows/rss-ingestion.yml', 'utf8')) as any;
    expect(rss.name).toBe('RSS ingestion');
  });

  // GitHub delays or drops scheduled runs at the top of the hour under load
  // (observed 2026-12-12..14: only 1 of 3 daily runs happened).
  it('keeps one daily fallback run off the top of the hour', () => {
    const schedule = doc.on.schedule;
    expect(schedule).toHaveLength(1);
    const [minute, hour] = schedule[0].cron.split(' ');
    expect(hour.split(',')).toHaveLength(1);
    expect(minute).not.toBe('0');
  });

  it('queues instead of overlapping runs', () => {
    expect(doc.concurrency?.['cancel-in-progress']).toBe(false);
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

  it('restores the Hugging Face model cache before discover and saves it after, even on a red run', () => {
    const steps = doc.jobs['discovery-ingest'].steps;
    const restoreIdx = steps.findIndex((s: any) => s.uses === 'actions/cache/restore@v4');
    const discoverIdx = steps.findIndex((s: any) => s.run === 'npm run discover');
    const saveIdx = steps.findIndex((s: any) => s.uses === 'actions/cache/save@v4');
    expect(steps.some((s: any) => s.uses === 'actions/cache@v4')).toBe(false);
    expect(restoreIdx).toBeGreaterThan(-1);
    expect(restoreIdx).toBeLessThan(discoverIdx);
    expect(saveIdx).toBeGreaterThan(discoverIdx);
    for (const idx of [restoreIdx, saveIdx]) {
      expect(steps[idx].with.path).toBe('.cache/hf');
      // Keyed on the model id, so threshold edits in config.ts do not bust the cache.
      expect(steps[idx].with.key).toBe('hf-Xenova-multilingual-e5-small-q8');
    }
    expect(steps[saveIdx].if).toBe("always() && hashFiles('.cache/hf/**') != ''");
  });

  it('passes the KEYWORD_PIPELINE repository variable and HF_CACHE_DIR to discover', () => {
    const step = doc.jobs['discovery-ingest'].steps.find((s: any) => s.run === 'npm run discover');
    expect(step?.env?.KEYWORD_PIPELINE).toBe('${{ vars.KEYWORD_PIPELINE }}');
    expect(step?.env?.HF_CACHE_DIR).toBe('.cache/hf');
  });

  it('passes RSS_TOPICS from repo variables to discover and rank jobs', () => {
    const discover = doc.jobs['discovery-ingest'].steps.find((s: any) => s.run === 'npm run discover');
    const rank = doc.jobs['rank-and-select'].steps.find((s: any) => s.run === 'npm run rank');
    expect(discover?.env?.RSS_TOPICS).toBe('${{ vars.RSS_TOPICS }}');
    expect(rank?.env?.RSS_TOPICS).toBe('${{ vars.RSS_TOPICS }}');
  });
});
