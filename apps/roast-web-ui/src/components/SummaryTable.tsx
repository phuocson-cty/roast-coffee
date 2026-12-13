import type { BatchMeta, BatchSummary } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import { summaryRows } from '../review/summaryModel';

/** The summary lines, one fixed-height row each: the label on the left, the value (tabular figures) on the right. */
export function SummaryTable({ summary, meta, locale }: { summary: BatchSummary; meta: BatchMeta | null; locale: Locale }) {
  const rows = summaryRows(summary, meta, locale);
  return (
    <div className="card sum-table" role="table" aria-label={t(locale, 'web.sum.title')}>
      {rows.map((row) => (
        <div key={row.key} className="sum-row" role="row">
          <span className="sum-label" role="rowheader">
            {t(locale, row.key)}
          </span>
          <span className="num" role="cell">
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}
