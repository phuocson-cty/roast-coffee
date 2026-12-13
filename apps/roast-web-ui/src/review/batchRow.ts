import type { BatchListItem } from '@roast/protocol/browser';
import type { Locale } from '@roast/i18n';
import { fmt } from '@roast/client';
import { formatNumber } from '../numfmt';

export const MISSING = '—';

export interface BatchRow {
  id: string;
  lot: string;
  /** `DD/MM HH:MM` of CHARGE in the time zone. */
  date: string;
  weightIn: string;
  weightOut: string;
  total: string;
  dtr: string;
  loss: string;
  status: 'dropped' | 'aborted' | 'roasting';
}

/** `15,0 kg`, or a dash for a missing weight. */
export const kg = (locale: Locale, v: number | null): string => (v === null ? MISSING : `${formatNumber(locale, v, 1)} kg`);

/** One-decimal percent, or a dash. */
export const pct = (locale: Locale, v: number | null): string => (v === null ? MISSING : `${formatNumber(locale, v, 1)}%`);

function dateText(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')} ${get('hour')}:${get('minute')}`;
}

export function batchRow(item: BatchListItem, locale: Locale, timeZone: string): BatchRow {
  const seconds = item.summary?.totalSec ?? (item.endedAt !== null ? (item.endedAt - item.chargeAt) / 1000 : null);
  return {
    id: item.id,
    lot: item.lot,
    date: dateText(item.chargeAt, timeZone),
    weightIn: kg(locale, item.weightKg),
    weightOut: kg(locale, item.roastedKg),
    total: seconds === null ? MISSING : fmt.elapsed(seconds),
    dtr: pct(locale, item.summary?.dtr ?? null),
    loss: pct(locale, item.summary?.weightLossPct ?? null),
    status: item.status,
  };
}
