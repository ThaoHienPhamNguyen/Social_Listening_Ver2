import Link from 'next/link';
import { CATEGORIES } from '../lib/categories';
import { SOURCE_LABELS, formatTrendingScore } from '../lib/hot-topic-format';
import type { EnrichedHotTopicRow } from '../lib/topic-engagement';

function categoryMeta(categoryHint: string[] | undefined) {
  const value = categoryHint?.[0];
  return CATEGORIES.find((c) => c.value === value);
}

export function TrendingTable({ rows }: { rows: EnrichedHotTopicRow[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-ink-3 text-center py-12">Chưa có dữ liệu trending.</p>;
  }

  return (
    <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
      <div className="divide-y divide-line">
        {rows.map((row, i) => {
          const meta = categoryMeta(row.categoryHint);
          return (
            <Link
              key={row.id}
              href={`/topic/${encodeURIComponent(row.keyword)}`}
              className="flex items-start gap-3 px-5 py-4 hover:bg-muted transition-colors group"
            >
              <span className="w-5 pt-0.5 text-center text-xs font-bold text-ink-3 flex-shrink-0">{i + 1}</span>
              <div className="flex-1 min-w-0">
                {/* Big topics are a short name; stories a headline cut at 2 lines (full text on hover and on the topic page). */}
                <p title={row.keyword} className="text-sm font-semibold text-ink line-clamp-2 break-words leading-snug group-hover:text-brand transition-colors">
                  {row.keyword}
                </p>
                <div className="flex items-center gap-2 mt-1">
                  {meta && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-ink-3">
                      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: meta.color }} />
                      {meta.label}
                    </span>
                  )}
                  <span className="text-[11px] text-ink-3">
                    {row.sources && row.sources.length > 1
                      ? row.sources.map((s) => SOURCE_LABELS[s]).join(', ')
                      : SOURCE_LABELS[row.source]}
                  </span>
                  {row.source === 'rss' && row.metricValue > 0 && (
                    <span className="text-[11px] text-ink-3">{row.metricValue} bài</span>
                  )}
                  {/* Score sits under the title so the title gets the full width. */}
                  <span className="ml-auto text-xs font-bold text-ink-2 whitespace-nowrap">
                    {formatTrendingScore(row.trendingScore)}
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
