import type { Reading } from '@roast/core';
import type { MachineProfile, RoasterDriver } from '@roast/drivers';
import type { DeviceStatus } from '@roast/protocol';
import type { Clock } from './clock.js';

export interface SamplerOptions {
  periodMs: number;
  readTimeoutMs: number;
  /** An open that takes longer counts as a failed open (retried with backoff). */
  openTimeoutMs: number;
  failuresBeforeReopen: number;
  backoffMs: number[];
}

export const DEFAULT_SAMPLER_OPTIONS: SamplerOptions = {
  periodMs: 1000,
  readTimeoutMs: 800,
  openTimeoutMs: 3000,
  failuresBeforeReopen: 3,
  backoffMs: [1000, 2000, 5000, 10000],
};

const NULL_READING: Reading = { bt: null, et: null };

class TimeoutError extends Error {}

/**
 * Reads the driver on a fixed 1 Hz grid (start + n·period, never drifting) and calls
 * onReading exactly once per tick — a null reading when the roaster is silent or gone.
 * A read with no bean value is passed on as it is, with status no_signal: the driver works, so nothing is reopened.
 * Failing drivers are closed and reopened with backoff; a batch never stops for it.
 */
export class Sampler {
  private readonly opts: SamplerOptions;
  private startMs = 0;
  /** The last grid point scheduled, counted from the start. */
  private lastTick = 0;
  private timer: unknown = null;
  private stopped = false;
  private isOpen = false;
  private opening = false;
  /** The driver.read() call that has not settled yet, if any (identity-checked so a stale one never clears a newer one). */
  private inFlight: Promise<Reading> | null = null;
  private failures = 0;
  private backoffIdx = 0;
  private nextOpenAt = 0;
  private _device: DeviceStatus;

  constructor(
    private readonly driver: RoasterDriver,
    private readonly profile: MachineProfile,
    private readonly port: string,
    private readonly clock: Clock,
    private readonly onReading: (r: Reading, atMs: number, device: DeviceStatus) => void,
    opts: Partial<SamplerOptions> = {},
  ) {
    this.opts = { ...DEFAULT_SAMPLER_OPTIONS, ...opts };
    this._device = { status: 'disconnected', driver: driver.kind, profile: profile.id, port, lastReadingAt: null };
  }

  get device(): DeviceStatus {
    return { ...this._device };
  }

  async start(): Promise<void> {
    this.stopped = false;
    this.startMs = this.clock.monotonic();
    this.lastTick = 0;
    await this.attemptOpen();
    this.schedule();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (this.isOpen) {
      this.isOpen = false;
      await this.driver.close().catch(() => {});
    }
  }

  private schedule(): void {
    if (this.stopped) return;
    const { periodMs } = this.opts;
    const now = this.clock.monotonic();
    // A timer can fire just before its grid point (Node drops the fraction of a delay): never schedule that point again.
    const n = Math.max(Math.floor((now - this.startMs) / periodMs), this.lastTick) + 1;
    this.lastTick = n;
    const due = this.startMs + n * periodMs;
    this.timer = this.clock.setTimeout(() => void this.tick(due), due - now);
  }

  private async tick(due: number): Promise<void> {
    this.timer = null;
    if (this.stopped) return;
    try {
      await this.sample(due);
    } catch {
      // sample() reports every expected failure itself; never let one escape as an unhandled rejection
    } finally {
      this.schedule();
    }
  }

  /** `due` is the grid point on the monotonic clock; the reading is stamped with the clock's time of that point. */
  private async sample(due: number): Promise<void> {
    const at = Math.round(this.clock.now() - (this.clock.monotonic() - due));
    if (!this.isOpen) {
      if (!this.opening && due >= this.nextOpenAt) void this.attemptOpen();
      this.emit(NULL_READING, at, 'disconnected');
      return;
    }
    if (this.inFlight) {
      // an earlier read timed out but is still pending: reading again would collide frames on a serial/Modbus link
      this.emit(NULL_READING, at, this.recordFailure(due));
      return;
    }
    let r: Reading;
    try {
      r = await this.readWithTimeout();
    } catch {
      if (this.stopped) return;
      this.emit(NULL_READING, at, this.recordFailure(due));
      return;
    }
    if (this.stopped) return;
    this.failures = 0;
    this.backoffIdx = 0;
    if (r.bt === null) {
      this.emit(r, at, 'no_signal');
      return;
    }
    this._device.lastReadingAt = at;
    this.emit(r, at, 'ok');
  }

  /** Counts a failed read; closes the driver and schedules a reopen after enough of them. Returns the status to report. */
  private recordFailure(due: number): DeviceStatus['status'] {
    this.failures++;
    if (this.failures < this.opts.failuresBeforeReopen) return 'no_signal';
    this.isOpen = false;
    this.failures = 0;
    void this.driver.close().catch(() => {});
    this.scheduleReopen(due);
    return 'disconnected';
  }

  private emit(r: Reading, at: number, status: DeviceStatus['status']): void {
    this._device.status = status;
    try {
      this.onReading(r, at, this.device);
    } catch {
      // a throwing consumer is not a driver problem and must not disturb the schedule
    }
  }

  private scheduleReopen(from: number): void {
    const { backoffMs } = this.opts;
    this.nextOpenAt = from + backoffMs[Math.min(this.backoffIdx, backoffMs.length - 1)]!;
    this.backoffIdx = Math.min(this.backoffIdx + 1, backoffMs.length - 1);
  }

  private async attemptOpen(): Promise<void> {
    this.opening = true;
    try {
      await this.openWithTimeout();
      if (this.stopped) {
        await this.driver.close().catch(() => {});
        return;
      }
      this.isOpen = true;
      this.failures = 0;
      this.inFlight = null; // a read left over from the previous connection belongs to a handle that is gone
    } catch {
      this.scheduleReopen(this.clock.monotonic());
    } finally {
      this.opening = false;
    }
  }

  /** Rejects after openTimeoutMs; an open that succeeds after that is closed again instead of being used. */
  private openWithTimeout(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let timedOut = false;
      const h = this.clock.setTimeout(() => {
        timedOut = true;
        reject(new TimeoutError('open timeout'));
      }, this.opts.openTimeoutMs);
      let opened: Promise<void>;
      try {
        opened = this.driver.open(this.profile, this.port);
      } catch (err) {
        this.clock.clearTimeout(h);
        reject(err);
        return;
      }
      opened.then(
        () => {
          this.clock.clearTimeout(h);
          // A stale open that lands after a newer attempt opened (or is opening) the driver must not tear that down.
          if (timedOut) {
            if (!this.isOpen && !this.opening) void this.driver.close().catch(() => {});
          } else resolve();
        },
        (err: unknown) => {
          this.clock.clearTimeout(h);
          reject(err);
        },
      );
    });
  }

  private readWithTimeout(): Promise<Reading> {
    return new Promise<Reading>((resolve, reject) => {
      const h = this.clock.setTimeout(() => reject(new TimeoutError('read timeout')), this.opts.readTimeoutMs);
      const read = this.driver.read();
      this.inFlight = read;
      const settled = () => {
        if (this.inFlight === read) this.inFlight = null;
      };
      read.then(
        (r) => {
          settled();
          this.clock.clearTimeout(h);
          resolve(r);
        },
        (err: unknown) => {
          settled();
          this.clock.clearTimeout(h);
          reject(err);
        },
      );
    });
  }
}
