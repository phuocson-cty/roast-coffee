import type { BatchMeta, EventType, Phase, RoastEvent, SessionState } from './types.js';

export interface PhaseSpan {
  seconds: number;
  pct: number;
}

export interface BatchSummary {
  batchId: string;
  totalSec: number;
  chargeBt: number | null;
  tp: { t: number; bt: number | null } | null;
  dryEnd: { t: number; bt: number | null } | null;
  fc: { t: number; bt: number | null } | null;
  sc: { t: number; bt: number | null } | null;
  dropBt: number | null;
  phases: { drying: PhaseSpan | null; maillard: PhaseSpan | null; development: PhaseSpan | null };
  /** Development time ratio in percent (0..100); `SessionEngine.liveDtr` uses the same unit. */
  dtr: number | null;
  weightLossPct: number | null;
  gasAir: RoastEvent[];
  notes: RoastEvent[];
}

const find = (events: readonly RoastEvent[], type: EventType) => events.find((e) => e.type === type);
const point = (e: RoastEvent | undefined) => (e ? { t: e.t, bt: e.bt } : null);
const byTime = (a: RoastEvent, b: RoastEvent) => a.t - b.t;

/** A batch is roasting: from Charge until Drop or Abort. */
export function isRoasting(state: SessionState): boolean {
  return state === 'ROASTING' || state === 'DEVELOPMENT';
}

export function phaseOf(state: SessionState, events: readonly RoastEvent[]): Phase {
  if (!isRoasting(state)) return 'IDLE';
  if (!find(events, 'DRY_END')) return 'DRYING';
  if (!find(events, 'FC')) return 'MAILLARD';
  return 'DEVELOPMENT';
}

export interface PhaseSpans {
  drying: PhaseSpan | null;
  maillard: PhaseSpan | null;
  development: PhaseSpan | null;
}

/**
 * Phase times against a roast horizon `endT` (seconds). A phase is null when its opening event is missing
 * (drying needs CHARGE, maillard DRY_END, development FC) or when `endT <= 0`; a phase whose closing event is
 * missing runs to `endT`. Drying with no DRY_END closes at FC when there is one (the dry-end mark was skipped), so the
 * spans never overlap. `pct` is relative to `endT`.
 */
export function phaseSpans(events: readonly RoastEvent[], endT: number): PhaseSpans {
  const charge = find(events, 'CHARGE');
  const dryEnd = find(events, 'DRY_END');
  const fc = find(events, 'FC');
  const span = (from: RoastEvent | undefined, to: RoastEvent | undefined): PhaseSpan | null => {
    if (!from || endT <= 0) return null;
    const seconds = (to ? to.t : endT) - from.t;
    return { seconds, pct: (seconds / endT) * 100 };
  };
  return { drying: span(charge, dryEnd ?? fc), maillard: span(dryEnd, fc), development: span(fc, undefined) };
}

export function summarize(meta: BatchMeta, events: readonly RoastEvent[]): BatchSummary {
  const charge = find(events, 'CHARGE');
  const dryEnd = find(events, 'DRY_END');
  const fc = find(events, 'FC');
  const drop = find(events, 'DROP');
  const lastT = events.reduce((m, e) => Math.max(m, e.t), 0);
  const totalSec = drop ? drop.t : lastT;

  // A summary reports only phases that both opened and closed, so a phase `phaseSpans` closed at the horizon is dropped.
  const open = phaseSpans(events, totalSec);
  const phases: PhaseSpans = {
    drying: dryEnd ? open.drying : null,
    maillard: fc ? open.maillard : null,
    development: drop ? open.development : null,
  };
  const development = phases.development;

  return {
    batchId: meta.id,
    totalSec,
    chargeBt: charge?.bt ?? null,
    tp: point(find(events, 'TP')),
    dryEnd: point(dryEnd),
    fc: point(fc),
    sc: point(find(events, 'SC')),
    dropBt: drop?.bt ?? null,
    phases,
    dtr: development ? development.pct : null,
    weightLossPct:
      meta.roastedKg !== null && meta.weightKg > 0 ? ((meta.weightKg - meta.roastedKg) / meta.weightKg) * 100 : null,
    gasAir: events.filter((e) => e.type === 'GAS_AIR').sort(byTime),
    notes: events.filter((e) => e.type === 'NOTE').sort(byTime),
  };
}
