export interface Clock {
  /** Wall time in ms. NTP and the system move it, in both directions. */
  now(): number;
  /** Ms since an arbitrary point; never corrected, and it starts again with the process. */
  monotonic(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  monotonic: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};
