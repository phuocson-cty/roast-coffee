import type { BatchMeta, BatchSummary, PhaseSpan } from '@roast/core';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { fmt } from '@roast/client';
import { formatNumber } from '../numfmt';
import { MISSING, kg, pct } from './batchRow';

export const temp = (locale: Locale, v: number | null): string => (v === null ? MISSING : `${formatNumber(locale, v, 1)}°C`);

export const point = (locale: Locale, p: { t: number; bt: number | null } | null): string => (p ? `${fmt.elapsed(p.t)} ${temp(locale, p.bt)}` : MISSING);

const phase = (locale: Locale, p: PhaseSpan | null): string => (p ? `${fmt.elapsed(p.seconds)} ${pct(locale, p.pct)}` : MISSING);

/**
 * The summary lines in screen order. The weights appear only when the data exists: `weightIn` with a `meta`,
 * `weightOut` and `weightLoss` once the roasted weight is known.
 */
export function summaryRows(summary: BatchSummary, meta: BatchMeta | null, locale: Locale): Array<{ key: MessageKey; value: string }> {
  const rows: Array<{ key: MessageKey; value: string }> = [
    { key: 'summary.total', value: fmt.elapsed(summary.totalSec) },
    { key: 'summary.charge', value: temp(locale, summary.chargeBt) },
    { key: 'summary.tp', value: point(locale, summary.tp) },
    { key: 'summary.dryEnd', value: point(locale, summary.dryEnd) },
    { key: 'summary.fc', value: point(locale, summary.fc) },
    { key: 'summary.sc', value: point(locale, summary.sc) },
    { key: 'summary.drop', value: temp(locale, summary.dropBt) },
    { key: 'summary.drying', value: phase(locale, summary.phases.drying) },
    { key: 'summary.maillard', value: phase(locale, summary.phases.maillard) },
    { key: 'summary.development', value: phase(locale, summary.phases.development) },
    { key: 'summary.dtr', value: pct(locale, summary.dtr) },
  ];
  if (meta) {
    rows.push({ key: 'summary.weightIn', value: kg(locale, meta.weightKg) });
    if (meta.roastedKg !== null) {
      rows.push({ key: 'summary.weightOut', value: kg(locale, meta.roastedKg) });
      rows.push({ key: 'summary.weightLoss', value: pct(locale, summary.weightLossPct) });
    }
  }
  return rows;
}

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** `Gas 40% / Gió 30%` from the numbers of a gas/air event; its typed text when it has neither number. */
function describeEvent(locale: Locale, e: BatchSummary['gasAir'][number]): string {
  const p = e.payload;
  const parts: string[] = [];
  if (typeof p?.gas === 'number') parts.push(t(locale, 'mail.gas', { value: `${formatNumber(locale, p.gas, 0)}%` }));
  if (typeof p?.air === 'number') parts.push(t(locale, 'mail.air', { value: `${formatNumber(locale, p.air, 0)}%` }));
  return parts.length > 0 ? parts.join(' / ') : collapse(p?.text ?? '');
}

/** The gas/air changes and the notes in time order, `MM:SS text`, on one line each (gas/air as labelled numbers). */
export function timelineLines(summary: BatchSummary, locale: Locale): string[] {
  const line = (e: BatchSummary['gasAir'][number], text: string): string => `${fmt.elapsed(e.t)} ${text}`.trimEnd();
  const gasAir = new Set<BatchSummary['gasAir'][number]>(summary.gasAir);
  return [...summary.gasAir, ...summary.notes]
    .sort((x, y) => x.t - y.t)
    .map((e) => line(e, gasAir.has(e) ? describeEvent(locale, e) : collapse(e.payload?.text ?? '')));
}

/** The heading of the summary: the batch id, lot, operator and the `DD/MM/YYYY HH:MM` of CHARGE in `timeZone`. */
export function summaryHeading(batch: BatchMeta, timeZone: string): { id: string; lot: string; operator: string; date: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(batch.chargeAt));
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return {
    id: batch.id,
    lot: batch.lot,
    operator: batch.operator,
    date: `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`,
  };
}
