import { detectTurningPoint } from './analysis.js';
import type { EngineOptions, EventType, FailureReason, MarkType, Result, RoastEvent, Sample } from './types.js';

/** The marks an operator can correct, in the order a roast makes them. Charge and Drop are not among them. */
export const MARK_TYPES: readonly MarkType[] = ['TP', 'DRY_END', 'FC', 'SC'];
const ORDER: readonly EventType[] = ['CHARGE', ...MARK_TYPES, 'DROP'];
/** A reading further than this (seconds) from a moment says nothing about it. */
const NEAR_SEC = 1.5;

export interface MarkedCurve {
  events: readonly RoastEvent[];
  samples: readonly Sample[];
  /** The latest moment a mark can have: now while the batch roasts, its Drop after that. */
  endT: number;
}

/** What one correction does. `t` null takes the mark away. */
export interface MarkEdit {
  type: MarkType;
  t: number | null;
  source: string;
}

export interface MarkChange {
  type: MarkType;
  from: RoastEvent | null;
  to: RoastEvent | null;
}

const find = (events: readonly RoastEvent[], type: EventType) => events.find((e) => e.type === type);

/** The recorded temperatures at `t`; null where the curve has a gap. */
export function curveAt(samples: readonly Sample[], t: number): { bt: number | null; et: number | null } {
  let best: Sample | null = null;
  for (const s of samples) if (best === null || Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
  return best !== null && Math.abs(best.t - t) <= NEAR_SEC ? { bt: best.bt, et: best.et } : { bt: null, et: null };
}

/** The marks before and after `type`: it must lie strictly between them, and not after `endT`. */
function neighbours(events: readonly RoastEvent[], type: MarkType, endT: number): { after: number; before: number | null; endT: number } {
  const at = ORDER.indexOf(type);
  let after = 0;
  let before: number | null = null;
  ORDER.forEach((other, i) => {
    const e = find(events, other);
    if (!e || i === at) return;
    if (i < at) after = Math.max(after, e.t);
    else before = before === null ? e.t : Math.min(before, e.t);
  });
  return { after, before, endT };
}

const between = (n: ReturnType<typeof neighbours>, t: number): boolean => t > n.after && (n.before === null || t < n.before) && t <= n.endT;

/** The first and last whole second a screen offers for a mark, between its neighbours. `hi < lo`: there is no room. */
export function markLimits(c: Pick<MarkedCurve, 'events' | 'endT'>, type: MarkType): { lo: number; hi: number } {
  const { after, before, endT } = neighbours(c.events, type, c.endT);
  return { lo: Math.floor(after) + 1, hi: Math.min(Math.floor(endT), before === null ? Infinity : Math.ceil(before) - 1) };
}

/** Where the Drop of a finished batch can lie: after its last mark, up to its last reading. */
export function dropLimits(c: { events: readonly RoastEvent[]; samples: readonly Sample[] }): { lo: number; hi: number } {
  const lastMark = c.events.reduce((m, e) => (e.type === 'DROP' ? m : Math.max(m, e.t)), 0);
  return { lo: Math.floor(lastMark) + 1, hi: Math.floor(c.samples.at(-1)?.t ?? 0) };
}

/** When the beans first reached `dryEndC` after the turning point, from the curve. */
export function dryEndCrossing(events: readonly RoastEvent[], samples: readonly Sample[], dryEndC: number): number | null {
  const tp = find(events, 'TP');
  if (!tp) return null;
  return samples.find((s) => s.t > tp.t && s.bt !== null && s.bt >= dryEndC)?.t ?? null;
}

/**
 * Moves, adds or removes one mark and returns the new events with what changed. The temperatures come from the recorded curve.
 * - Taking First Crack away takes Second Crack with it.
 * - An early First Crack stops the automatic Dry End, so a change of First Crack fills a missing one in where the curve
 *   crossed `dryEndC`. While the batch roasts (`live`) that also follows any other removal, and a missing TP is found again:
 *   the next reading would mark them anyway, at the wrong moment.
 * A mark that is already so changes nothing.
 */
export function editMark(
  c: MarkedCurve,
  edit: MarkEdit,
  auto: Pick<EngineOptions, 'tpRiseC' | 'tpConsecutive'> & { dryEndC: number | null },
  live: boolean,
): Result<{ events: RoastEvent[]; changes: MarkChange[] }> {
  const { type, t, source } = edit;
  const refuse = (message: string, reason?: FailureReason): Result<never> => ({ ok: false, code: 'BAD_REQUEST', message, ...(reason && { reason }) });
  const old = find(c.events, type);
  if (t === (old?.t ?? null)) return { ok: true, value: { events: [...c.events], changes: [] } };

  const make = (kind: MarkType, at: number, by: string): RoastEvent => ({ type: kind, t: at, ...curveAt(c.samples, at), source: by });
  let events: RoastEvent[];
  if (t === null) {
    events = c.events.filter((e) => e.type !== type && !(type === 'FC' && e.type === 'SC'));
  } else {
    if (type === 'SC' && !find(c.events, 'FC')) return refuse('second crack needs a first crack', 'mark_out_of_range');
    if (!between(neighbours(c.events, type, c.endT), t)) return refuse(`${type} must lie between the marks beside it`, 'mark_out_of_range');
    const event = make(type, t, source);
    events = old ? c.events.map((e) => (e === old ? event : e)) : [...c.events, event];
  }

  const fill = (kind: MarkType, at: number | null | undefined): void => {
    if (at === null || at === undefined || find(events, kind)) return;
    if (between(neighbours(events, kind, c.endT), at)) events.push(make(kind, at, 'auto'));
  };
  if (live && t === null) fill('TP', detectTurningPoint(c.samples, auto.tpRiseC, auto.tpConsecutive)?.t);
  if ((type === 'FC' || (live && t === null)) && auto.dryEndC !== null) fill('DRY_END', dryEndCrossing(events, c.samples, auto.dryEndC));

  const changes = MARK_TYPES.flatMap((kind): MarkChange[] => {
    const from = find(c.events, kind) ?? null;
    const to = find(events, kind) ?? null;
    return from === to ? [] : [{ type: kind, from, to }];
  });
  return { ok: true, value: { events, changes } };
}
