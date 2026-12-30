import { DEFAULT_ENGINE_OPTIONS, editMark, type MarkType, type Result, type RoastEvent, type Sample } from '@roast/core';
import { fmt, type PillId } from '@roast/client';
import { t, type Locale } from '@roast/i18n';
import type { Command, SetMarkResult } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { formatNumber } from '../numfmt';

/** How long the frame that corrects a mark stays in the dock after the press, or after the last touch in it. */
export const EDIT_SEC = 30;
/** How long (seconds of the roast) what a correction did stays in the dock. */
export const NOTICE_SEC = 15;

/** The mark buttons that open the editor once their mark is made. Charge and Drop are not corrected here. */
export const PILL_MARK: Partial<Record<PillId, MarkType>> = { tp: 'TP', dry: 'DRY_END', fc: 'FC', sc: 'SC' };

export const markName = (locale: Locale, type: MarkType): string => t(locale, `web.mark.${type}`);

/** `03:22 · 117,7°`. */
export const markPoint = (locale: Locale, p: { t: number; bt: number | null }): string => `${fmt.elapsed(p.t)} · ${p.bt === null ? '—' : `${formatNumber(locale, p.bt, 1)}°`}`;

/** The mark an operator pressed in the last seconds (never one roastd made by itself), which opens the frame by itself. */
export function recentMark(events: readonly RoastEvent[], nowT: number | null): (RoastEvent & { type: MarkType }) | null {
  if (nowT === null) return null;
  let newest: (RoastEvent & { type: MarkType }) | null = null;
  for (const e of events) {
    if (e.type !== 'TP' && e.type !== 'DRY_END' && e.type !== 'FC' && e.type !== 'SC') continue;
    if (e.source === 'auto' || nowT - e.t > EDIT_SEC) continue;
    if (newest === null || e.t >= newest.t) newest = { ...e, type: e.type };
  }
  return newest;
}

/** The marks as they would be with `type` at `at`, by the rules roastd applies; as they are when that is not allowed. */
export function previewEvents(c: { events: RoastEvent[]; samples: Sample[]; endT: number }, type: MarkType, at: number, dryEndC: number | null, live: boolean): RoastEvent[] {
  const r = editMark(c, { type, t: at, source: '' }, { ...DEFAULT_ENGINE_OPTIONS, dryEndC }, live);
  return r.ok ? r.value.events : c.events;
}

/** `at` moved by `by` seconds, held inside the limits; where there is no room it stays. */
export function stepTo(at: number, by: number, { lo, hi }: { lo: number; hi: number }): number {
  return hi < lo ? at : Math.min(hi, Math.max(lo, at + by));
}

/** Sends one correction; a refusal or a throw comes back as the words to show. */
export async function sendMark(
  send: (c: Command) => Promise<Result<unknown>>,
  locale: Locale,
  batchId: string,
  event: MarkType,
  at: number | null,
): Promise<{ ok: true; value: SetMarkResult } | { ok: false; error: string }> {
  try {
    const r = await send({ cmd: 'set_mark', batchId, event, t: at });
    return r.ok ? { ok: true, value: r.value as SetMarkResult } : { ok: false, error: errorText(locale, r) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** One line for each mark that changed: `FC: 03:22 · 117,6° → 08:40 · 195,1°`. */
export function changeLines(locale: Locale, changes: SetMarkResult['changes']): string[] {
  return changes.map(({ type, from, to }) =>
    t(locale, 'web.marks.change', {
      mark: markName(locale, type),
      from: from ? markPoint(locale, from) : t(locale, 'web.marks.absent'),
      to: to ? markPoint(locale, to) : t(locale, 'web.marks.gone'),
    }),
  );
}
