import type { BatchMeta, RoastEvent, SessionState } from '@roast/core';

/** A question that waits for an answer in the dock: what the material is, and how many kg went in. */
export type ChipId = 'material' | 'kg';

/** Chips never show at or above this bean temperature (deg C): first crack is near and the operator must not be asked anything. */
export const QUIET_BT_C = 185;

/** Asked in this order, so the more useful answer comes first. */
const ORDER: readonly ChipId[] = ['material', 'kg'];

/**
 * The chips to offer now: only while ROASTING, after a TP or Dry End mark and before First Crack, below QUIET_BT_C (a reading
 * we do not have never hides them), and not the ones already confirmed on this batch. At most two, material first.
 */
export function chipsFor(v: {
  state: SessionState;
  batch: BatchMeta | null;
  events: RoastEvent[];
  bt: number | null;
  confirmed: ReadonlySet<ChipId>;
}): ChipId[] {
  if (v.state !== 'ROASTING' || v.batch === null) return [];
  if (v.bt !== null && v.bt >= QUIET_BT_C) return [];
  const has = (type: RoastEvent['type']): boolean => v.events.some((e) => e.type === type);
  if (has('FC') || !(has('TP') || has('DRY_END'))) return [];
  return ORDER.filter((id) => !v.confirmed.has(id)).slice(0, 2);
}
