import type { RoastEvent } from '@roast/core';

/**
 * When BT stopped falling onto the beans: the turning point, or a dry end or first crack when no turning point was
 * recorded (a bean sensor that dropped out early). Undefined while the fall is still on.
 */
export function turnedAt(events: readonly RoastEvent[]): number | undefined {
  const times = events.filter((e) => e.type === 'TP' || e.type === 'DRY_END' || e.type === 'FC').map((e) => e.t);
  return times.length === 0 ? undefined : Math.min(...times);
}
