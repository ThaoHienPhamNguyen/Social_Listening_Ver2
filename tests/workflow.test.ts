import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

describe('.github/workflows/rss-ingestion.yml', () => {
  const doc = load(readFileSync('.github/workflows/rss-ingestion.yml', 'utf8')) as any;

  it('defines both jobs', () => {
    expect(Object.keys(doc.jobs)).toEqual(['ingest-rss', 'crawl-content']);
  });

  it('gates crawl-content on ingest-rss via needs', () => {
    expect(doc['jobs']['crawl-content']['needs']).toBe('ingest-rss');
  });

  it('runs every 3 hours, off the top of the hour', () => {
    const schedule = doc.on.schedule;
    expect(schedule).toHaveLength(1);
    const [minute, hour] = schedule[0].cron.split(' ');
    expect(hour).toBe('*/3');
    expect(minute).not.toBe('0');
  });

  it('never runs two ingestions at once', () => {
    expect(doc.concurrency?.['cancel-in-progress']).toBe(false);
  });
});
