import type { Sample } from './types.js';

type TB = Pick<Sample, 't' | 'bt'>;

const MIN_ROR_POINTS = 5;

/**
 * Rate of rise in °C/min: least-squares slope of BT over the trailing `windowSec`
 * (samples with t > last.t - windowSec), ignoring null BT. Null with < 5 usable points.
 */
export function computeRor(samples: readonly TB[], windowSec: number): number | null {
  const last = samples[samples.length - 1];
  if (!last) return null;
  const from = last.t - windowSec;
  let n = 0;
  let sumT = 0;
  let sumB = 0;
  let sumTT = 0;
  let sumTB = 0;
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i]!;
    if (s.t <= from) break;
    if (s.bt === null) continue;
    const t = s.t - last.t; // small numbers: the squares of clock seconds are too large for a double
    n++;
    sumT += t;
    sumB += s.bt;
    sumTT += t * t;
    sumTB += t * s.bt;
  }
  if (n < MIN_ROR_POINTS) return null;
  const denom = n * sumTT - sumT * sumT;
  if (denom === 0) return null;
  return ((n * sumTB - sumT * sumB) / denom) * 60;
}

/**
 * Turning point: the BT minimum after CHARGE (t >= 0), confirmed once `consecutive`
 * samples in a row sit at or above min + riseC. Null samples are skipped. The minimum
 * must sit at least `minDropC` below the first reading after CHARGE: a drum still
 * heating before the beans fall rises without ever dipping, and is not a TP.
 */
export function detectTurningPoint(
  samples: readonly TB[],
  riseC: number,
  consecutive: number,
  minDropC = 20,
): { t: number; bt: number } | null {
  let min: { t: number; bt: number } | null = null;
  let chargeBt: number | null = null;
  let count = 0;
  for (const s of samples) {
    if (s.t < 0 || s.bt === null) continue;
    chargeBt ??= s.bt;
    if (min === null || s.bt < min.bt) {
      min = { t: s.t, bt: s.bt };
      count = 0;
    } else if (s.bt >= min.bt + riseC) {
      count++;
      if (count >= consecutive && min.bt <= chargeBt - minDropC) return min;
    } else {
      count = 0;
    }
  }
  return null;
}

/** Auto dry end fires only after TP (a preheated probe reads above the threshold at CHARGE). */
export function shouldAutoDryEnd(
  bt: number | null,
  hasTp: boolean,
  hasDryEnd: boolean,
  dryEndC: number,
): boolean {
  return hasTp && !hasDryEnd && bt !== null && bt >= dryEndC;
}
