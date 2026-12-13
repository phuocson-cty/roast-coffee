import type { FlowState } from '@roast/client';

/**
 * A button press is ignored this long after the next expected mark changed. The same 400 ms as `DEFAULT_GUARD_MS` in
 * packages/client/src/flow.ts (not exported there); a button press needs the guard `runDefault` has, or the second tap of a
 * double tap lands on the next mark (TP, then First Crack).
 */
export const PRESS_GUARD_MS = 400;

/**
 * True when a button press must be dropped: a command is still in flight, or the next expected mark changed less than 400 ms ago.
 * An armed Drop or Abort is left to the flow's own 400 ms rule for its confirming press.
 */
export function shouldIgnorePress(flow: FlowState, nowMs: number): boolean {
  if (flow.mode === 'confirm' && flow.armed) return false;
  return flow.inFlight || nowMs - flow.defaultChangedAt < PRESS_GUARD_MS;
}
