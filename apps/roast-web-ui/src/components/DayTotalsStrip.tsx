import { fmt } from '@roast/client';
import { t, type Locale } from '@roast/i18n';
import { formatNumber } from '../numfmt';
import { MISSING, pct } from '../review/batchRow';
import { dayLabel } from '../review/dayLabel';
import type { DayGroup } from '../review/dailyTotals';

/**
 * The totals of one day, above its rows: the date, then six fixed cells (batches, kg in, kg out, average loss, average
 * DTR, average time). Only dropped batches count; a value that has no data is a dash.
 */
export function DayTotalsStrip({ group, locale, onOpen }: { group: DayGroup; locale: Locale; onOpen(): void }) {
  const { totals } = group;
  const any = totals.batches > 0;
  const label = dayLabel(group.day);
  const cells: Array<{ key: string; label: string; value: string }> = [
    { key: 'count', label: t(locale, 'web.batches.count'), value: String(totals.batches) },
    { key: 'in', label: t(locale, 'web.batches.kgIn'), value: any ? formatNumber(locale, totals.kgIn, 1) : MISSING },
    { key: 'out', label: t(locale, 'web.batches.kgOut'), value: totals.weighed > 0 ? formatNumber(locale, totals.kgOut, 1) : MISSING },
    { key: 'loss', label: t(locale, 'web.batches.avgLoss'), value: pct(locale, totals.avgLossPct) },
    { key: 'dtr', label: t(locale, 'web.batches.avgDtr'), value: pct(locale, totals.avgDtr) },
    { key: 'time', label: t(locale, 'web.batches.avgTime'), value: totals.avgTotalSec === null ? MISSING : fmt.elapsed(totals.avgTotalSec) },
  ];
  // Kg out is the sum of the weighed batches only: say so when some of the day's batches were not weighed.
  const partial = any && totals.weighed > 0 && totals.weighed !== totals.batches;
  return (
    <div className="dstrip" role="group" aria-label={`${t(locale, 'web.batches.day')} ${label}`}>
      <div className="dstrip-head">
        <span className="num">{label}</span>
        {partial && <span className="dstrip-note">{t(locale, 'web.batches.weighed', { n: totals.weighed, total: totals.batches })}</span>}
        <button type="button" className="btn dstrip-open" onClick={onOpen}>
          {t(locale, 'web.review.open')}
        </button>
      </div>
      <div className="dstrip-cells">
        {cells.map((c) => (
          <div key={c.key} className="dcell">
            <span className="lbl">{c.label}</span>
            <span className="num">{c.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
