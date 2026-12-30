import type { BatchSummary } from './summary.js';
import type { BatchMeta } from './types.js';

export type DayBatch = BatchMeta & { summary: BatchSummary | null };

export interface DaySummary {
  good: number;
  bad: number;
  /** Green kg of the good batches. */
  kgIn: number;
  /** Roasted kg of the good batches that were weighed. */
  kgOut: number;
  weighed: number;
  /** Loss over the weighed batches together. */
  lossPct: number | null;
  /** Mean bean temperature at First Crack. The first batch, roasted in a drum still heating, and batches without the mark are left out. */
  fcBt: number | null;
  /** Good batches nobody marked First Crack on. */
  noFc: string[];
  noWeight: string[];
}

/** The figures of a roast day; `batches` in the order they were charged. */
export function daySummary(batches: readonly DayBatch[]): DaySummary {
  const good = batches.filter((b) => b.status === 'dropped');
  const weighed = good.filter((b) => b.roastedKg !== null);
  const sum = (of: readonly DayBatch[], kg: (b: DayBatch) => number): number => of.reduce((n, b) => n + kg(b), 0);
  const kgOut = sum(weighed, (b) => b.roastedKg!);
  const cracks = good.flatMap((b) => (b !== batches[0] && b.summary?.fc?.bt != null ? [b.summary.fc.bt] : []));
  return {
    good: good.length,
    bad: batches.filter((b) => b.status === 'aborted').length,
    kgIn: sum(good, (b) => b.weightKg),
    kgOut,
    weighed: weighed.length,
    lossPct: weighed.length === 0 ? null : (1 - kgOut / sum(weighed, (b) => b.weightKg)) * 100,
    fcBt: cracks.length === 0 ? null : cracks.reduce((a, b) => a + b, 0) / cracks.length,
    noFc: good.filter((b) => !b.summary?.fc).map((b) => b.id),
    noWeight: good.filter((b) => b.roastedKg === null).map((b) => b.id),
  };
}

/** `PS-20261230-02` is batch 2 of its day. */
export const numberOfDay = (batchId: string): string => String(Number(batchId.split('-').at(-1)) || batchId);
