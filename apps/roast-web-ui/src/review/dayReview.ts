import { dropLimits, markLimits, type Result, type RoastEvent, type Sample } from '@roast/core';
import type { Locale } from '@roast/i18n';
import type { BatchListItem, Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { sendMark } from './markEdit';

/** The batches charged from `from` on (and up to `to`), in the order they were roasted; the one still in the drum is left out. */
export function batchesOf(items: readonly BatchListItem[], from: number, to = Infinity): BatchListItem[] {
  return items.filter((b) => b.chargeAt >= from && b.chargeAt <= to && b.status !== 'roasting').sort((a, b) => a.chargeAt - b.chargeAt);
}

/** From when on a batch belongs to the day that ends: its start, or this morning when batches were charged by hand before it. */
export function dayStart(startedAt: number | null, now: number): number {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return startedAt === null ? midnight : Math.min(startedAt, midnight);
}

export type DayEdit = 'FC' | 'DROP';

export function editLimits(events: RoastEvent[], samples: Sample[], what: DayEdit): { lo: number; hi: number } {
  return what === 'DROP' ? dropLimits({ events, samples }) : markLimits({ events, endT: events.find((e) => e.type === 'DROP')?.t ?? 0 }, 'FC');
}

/** Saves one correction (`at` null: First Crack is not known). Null when it was saved, or the words that say why not. */
export async function saveDayEdit(send: (c: Command) => Promise<Result<unknown>>, locale: Locale, batchId: string, what: DayEdit, at: number | null): Promise<string | null> {
  if (what === 'FC' || at === null) {
    const r = await sendMark(send, locale, batchId, 'FC', at);
    return r.ok ? null : r.error;
  }
  try {
    const r = await send({ cmd: 'set_drop', batchId, t: at });
    return r.ok ? null : errorText(locale, r);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
