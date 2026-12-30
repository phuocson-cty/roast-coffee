import type { Sample } from './types.js';

type Reading = Pick<Sample, 't' | 'bt' | 'et'>;
type Point = { t: number; bt: number };

/** Beans out: BT and ET both this far (°C) under their highest of the last `OUT_WINDOW_SEC`, on two readings in a row. */
const OUT_FALL_C = 4;
const OUT_WINDOW_SEC = 15;
/** Beans in: BT falls this far (°C) within `IN_WINDOW_SEC`, once the emptied drum has warmed the probe again by `IN_RECOVERY_C`. */
const IN_FALL_C = 12;
/** Without that recovery the fall may still be that of the beans leaving, which is slower: it must be steeper to count. */
const IN_FALL_DIRECT_C = 18;
const IN_WINDOW_SEC = 6;
const IN_RECOVERY_C = 2;

/** The last reading at the highest BT among those newer than `after`. */
function lastPeak(points: readonly Point[], after: number): Point | null {
  let peak: Point | null = null;
  for (let i = points.length - 1; i >= 0 && points[i]!.t > after; i--) {
    if (peak === null || points[i]!.bt > peak.bt) peak = points[i]!;
  }
  return peak;
}

/** The newest `sec` seconds of readings that have a BT, oldest first. */
function newest(samples: readonly Reading[], sec: number): Array<Point & { et: number | null }> {
  const last = samples.at(-1);
  const out: Array<Point & { et: number | null }> = [];
  if (!last) return out;
  for (let i = samples.length - 1; i >= 0 && samples[i]!.t >= last.t - sec; i--) {
    const { t, bt, et } = samples[i]!;
    if (bt !== null) out.push({ t, bt, et });
  }
  return out.reverse();
}

/**
 * The beans have just left the drum: when BT stopped rising (the last reading at its peak), or null. Meant for the end of a
 * roast; the caller decides from when on it looks. Asked again on every reading.
 */
export function detectBeansOut(samples: readonly Reading[]): Point | null {
  const recent = newest(samples, OUT_WINDOW_SEC);
  const [a, b] = recent.slice(-2);
  if (!a || !b) return null;
  const peak = lastPeak(recent, Number.NEGATIVE_INFINITY)!;
  if (Math.max(a.bt, b.bt) > peak.bt - OUT_FALL_C) return null;
  const ets = recent.flatMap((s) => (s.et === null ? [] : [s.et]));
  // A probe that fails alone is not a drum being emptied.
  if (ets.length > 0 && (b.et === null || b.et > Math.max(...ets) - OUT_FALL_C)) return null;
  return { t: peak.t, bt: peak.bt };
}

/** The next beans have just gone into the drum emptied at `outT`: the last reading before BT plunged, or null. */
export function detectBeansIn(samples: readonly Reading[], outT: number): Point | null {
  const last = samples.at(-1);
  if (!last || last.bt === null) return null;
  const recent = newest(samples, IN_WINDOW_SEC);
  const peak = lastPeak(recent, outT);
  if (!peak || peak.bt - last.bt < IN_FALL_C) return null;
  // One wrong reading is not a fall: the one before it must be well on its way down too.
  if (peak.bt - recent.at(-2)!.bt < IN_FALL_C / 2) return null;
  let low = Number.POSITIVE_INFINITY;
  for (let i = samples.length - 1; i >= 0 && samples[i]!.t > outT; i--) {
    const s = samples[i]!;
    if (s.t < peak.t && s.bt !== null) low = Math.min(low, s.bt);
  }
  if (peak.bt - low >= IN_RECOVERY_C) return { t: peak.t, bt: peak.bt };
  if (peak.bt - last.bt < IN_FALL_DIRECT_C) return null;
  // One fall runs into the other: the second began where the way down to now is steepest.
  const bt = last.bt;
  const slope = (p: Point): number => (p.bt - bt) / (last.t - p.t);
  const start = recent.filter((p) => p.t > outT && p.t <= last.t - 3).reduce((a, p) => (slope(p) >= slope(a) ? p : a), peak);
  return { t: start.t, bt: start.bt };
}

/** BT is above what it was when the beans seemed to leave: they had not left. */
export function beansStillIn(samples: readonly Reading[], out: Point): boolean {
  const bt = samples.at(-1)?.bt ?? null;
  return bt !== null && bt > out.bt;
}
