import { useMemo } from 'react';
import type { BatchListItem } from '@roast/protocol/browser';
import { t, type Locale } from '@roast/i18n';
import { batchRow } from '../review/batchRow';
import { dailyTotals } from '../review/dailyTotals';
import { DayTotalsStrip } from './DayTotalsStrip';

export interface BatchListProps {
  items: BatchListItem[];
  locale: Locale;
  timeZone: string;
  selectedId: string | null;
  /** The id of the shared reference batch, marked in its row. */
  referenceId: string | null;
  onSelect(id: string): void;
  /** Opens the whole day, from its first Charge to its last. */
  onDay(from: number, to: number): void;
}

function Row({ item, locale, timeZone, selected, reference, onSelect }: { item: BatchListItem; locale: Locale; timeZone: string; selected: boolean; reference: boolean; onSelect(id: string): void }) {
  const row = batchRow(item, locale, timeZone);
  // `15,0 → 12,4 kg`: the unit once, at the end.
  const inOut = `${row.weightIn.replace(/ kg$/, '')} → ${row.weightOut}`;
  return (
    <button type="button" className={selected ? 'brow on' : 'brow'} aria-current={selected ? 'true' : undefined} onClick={() => onSelect(row.id)}>
      <span className="brow-l1">
        <span className="num brow-id">{row.id}</span>
        {reference && <span className="brow-ref">{t(locale, 'web.legend.ref')}</span>}
        <span className="num brow-date">{row.date}</span>
        <span className={`brow-status s-${row.status}`}>{t(locale, `batch.${row.status}`)}</span>
      </span>
      <span className="brow-lot" title={row.lot}>{row.lot}</span>
      <span className="brow-l3">
        <span className="num">{inOut}</span>
        <span className="num">{row.total}</span>
        <span className="num" title="DTR">DTR {row.dtr}</span>
        <span className="num" title={t(locale, 'summary.weightLoss')}>↓{row.loss}</span>
      </span>
    </button>
  );
}

/** The batches grouped by day (newest first), each day under its totals strip. The day groups are plain blocks of fixed-height rows. */
export function BatchList({ items, locale, timeZone, selectedId, referenceId, onSelect, onDay }: BatchListProps) {
  const groups = useMemo(() => dailyTotals(items, timeZone), [items, timeZone]);
  return (
    <>
      {groups.map((group) => (
        <section key={group.day} className="dgroup">
          <DayTotalsStrip group={group} locale={locale} onOpen={() => onDay(Math.min(...group.items.map((i) => i.chargeAt)), Math.max(...group.items.map((i) => i.chargeAt)))} />
          {group.items.map((item) => (
            <Row key={item.id} item={item} locale={locale} timeZone={timeZone} selected={item.id === selectedId} reference={item.id === referenceId} onSelect={onSelect} />
          ))}
        </section>
      ))}
    </>
  );
}
