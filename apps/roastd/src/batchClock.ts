import type { Clock } from './clock.js';

/** Less than this between the wall clock and the batch clock is drift, not a correction. */
const CORRECTION_MS = 500;

/**
 * The time batches are recorded in. Between batches it is the wall clock. While a batch is roasting it runs on from
 * where the wall clock stood, on the monotonic clock, so that a correction (the first NTP sync of a Pi that booted
 * without a network) is not counted as roast time. A correction taken up between batches is reported to `onShift`.
 */
export class BatchClock implements Clock {
  private offset: number;

  constructor(
    private readonly clock: Clock,
    private readonly roasting: () => boolean,
    private readonly onShift: (ms: number) => void = () => {},
  ) {
    this.offset = clock.now() - clock.monotonic();
  }

  now(): number {
    const mono = this.clock.monotonic();
    if (!this.roasting()) {
      const shift = this.clock.now() - mono - this.offset;
      if (Math.abs(shift) >= CORRECTION_MS) {
        this.offset += shift;
        this.onShift(shift);
      }
    }
    return Math.round(this.offset + mono);
  }

  monotonic(): number {
    return this.clock.monotonic();
  }

  setTimeout(fn: () => void, ms: number): unknown {
    return this.clock.setTimeout(fn, ms);
  }

  clearTimeout(h: unknown): void {
    this.clock.clearTimeout(h);
  }
}
