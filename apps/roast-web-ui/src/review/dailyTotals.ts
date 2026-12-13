import type { BatchListItem } from '@roast/protocol/browser';

export interface DayTotals {
  /** Dropped batches of the day. */
  batches: number;
  kgIn: number;
  /** Roasted kg of the dropped batches that were weighed. */
  kgOut: number;
  /** How many dropped batches have a roasted weight. */
  weighed: number;
  avgLossPct: number | null;
  avgDtr: number | null;
  avgTotalSec: number | null;
}

export interface DayGroup {
  /** `YYYY-MM-DD` in the time zone asked for. */
  day: string;
  /** Input order kept (newest first). */
  items: BatchListItem[];
  totals: DayTotals;
}

const mean = (values: number[]): number | null => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);

const present = (values: Array<number | null | undefined>): number[] => values.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));

function totalsOf(items: BatchListItem[]): DayTotals {
  const dropped = items.filter((b) => b.status === 'dropped');
  const out = present(dropped.map((b) => b.roastedKg));
  return {
    batches: dropped.length,
    kgIn: dropped.reduce((sum, b) => sum + b.weightKg, 0),
    kgOut: out.reduce((a, b) => a + b, 0),
    weighed: out.length,
    avgLossPct: mean(present(dropped.map((b) => b.summary?.weightLossPct))),
    avgDtr: mean(present(dropped.map((b) => b.summary?.dtr))),
    avgTotalSec: mean(present(dropped.map((b) => b.summary?.totalSec))),
  };
}

/** Groups the list by the day of CHARGE in `timeZone`, newest day first; only dropped batches count toward a day's totals. */
export function dailyTotals(items: BatchListItem[], timeZone: string): DayGroup[] {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const days = new Map<string, BatchListItem[]>();
  for (const item of items) {
    const day = format.format(new Date(item.chargeAt));
    const list = days.get(day);
    if (list) list.push(item);
    else days.set(day, [item]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([day, group]) => ({ day, items: group, totals: totalsOf(group) }));
}
