export interface SeriesPoint {
  t: number;
  v: number;
}

/**
 * Splits readings into runs of consecutive ones. A missing reading (no number, or no time) ends the run, so every chart
 * shows a gap where the probe gave nothing, never a line drawn across it.
 */
export function readingRuns<S extends { t: number }>(samples: readonly S[], value: (s: S) => number | null | undefined): SeriesPoint[][] {
  const out: SeriesPoint[][] = [];
  let run: SeriesPoint[] = [];
  for (const s of samples) {
    const v = value(s);
    if (typeof v === 'number' && Number.isFinite(v) && Number.isFinite(s.t)) {
      run.push({ t: s.t, v });
    } else if (run.length > 0) {
      out.push(run);
      run = [];
    }
  }
  if (run.length > 0) out.push(run);
  return out;
}
