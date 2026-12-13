import type { BatchSummary } from '@roast/core';
import type { Locale } from '@roast/i18n';
import { fmt } from '@roast/client';
import { pct } from './batchRow';
import { point, temp } from './summaryModel';

/**
 * The figures of the batch just dropped, for the strip on the roast screen: total time, FC (time and temperature), Drop
 * (time and temperature) and the weight loss, which is null until the roasted weight is known.
 */
export function lastBatchLine(summary: BatchSummary, locale: Locale): { total: string; fc: string; drop: string; loss: string | null } {
  return {
    total: fmt.elapsed(summary.totalSec),
    fc: point(locale, summary.fc),
    drop: `${fmt.elapsed(summary.totalSec)} ${temp(locale, summary.dropBt)}`,
    loss: summary.weightLossPct === null ? null : pct(locale, summary.weightLossPct),
  };
}

/** The batch id for a narrow strip: the counter after the last dash with a leading `#` (`PS-20261212-03` is `#03`). No dash, or nothing after it: the id as it is. */
export function shortBatchId(id: string): string {
  const dash = id.lastIndexOf('-');
  if (dash < 0 || dash === id.length - 1) return id;
  return `#${id.slice(dash + 1)}`;
}

/** A figure of the strip split at its first space: the time, and the temperature after it (null when there is none). */
export function splitReading(value: string): { time: string; temp: string | null } {
  const space = value.indexOf(' ');
  return space < 0 ? { time: value, temp: null } : { time: value.slice(0, space), temp: value.slice(space + 1) };
}
