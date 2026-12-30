import { computeRor, detectTurningPoint, shouldAutoDryEnd } from './analysis.js';
import { elapsedSeconds } from './format.js';
import { curveAt, editMark, type MarkChange } from './marks.js';
import { isRoasting, phaseOf, summarize, type BatchSummary } from './summary.js';
import type {
  BatchMeta,
  EngineOptions,
  ErrorCode,
  EventPayload,
  EventType,
  MarkType,
  Phase,
  Reading,
  Result,
  RoastEvent,
  Sample,
  SessionState,
  Species,
} from './types.js';

const GAP_FILL_SEC = 1.5;
const round1 = (v: number) => Math.round(v * 10) / 10;
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(code: ErrorCode, message: string): Result<T> => ({ ok: false, code, message });

/** Opaque result of `SessionEngine.checkpoint()`. */
export interface EngineCheckpoint {
  readonly state: SessionState;
  readonly batch: BatchMeta | null;
  readonly events: readonly RoastEvent[];
  readonly samples: Sample[];
  readonly samplesLength: number;
}

/**
 * Pure roast session state machine: no I/O, no timers. The caller passes wall-clock
 * times (epoch ms) in; elapsed `t` is derived from the batch's CHARGE time.
 */
export class SessionEngine {
  private _state: SessionState = 'IDLE';
  private _batch: BatchMeta | null = null;
  private _samples: Sample[] = [];
  private _events: RoastEvent[] = [];
  private _lastReading: Reading | null = null;

  constructor(private readonly opts: EngineOptions) {}

  get state(): SessionState {
    return this._state;
  }
  get phase(): Phase {
    return phaseOf(this._state, this._events);
  }
  get batch(): BatchMeta | null {
    return this._batch;
  }
  get samples(): readonly Sample[] {
    return this._samples;
  }
  get events(): readonly RoastEvent[] {
    return this._events;
  }
  get lastReading(): Reading | null {
    return this._lastReading;
  }

  private get active(): boolean {
    return isRoasting(this._state);
  }

  private has(type: EventType): boolean {
    return this._events.some((e) => e.type === type);
  }

  /** t of the newest batch sample after CHARGE, or null before the first one. */
  private lastBatchT(): number | null {
    const last = this._samples[this._samples.length - 1];
    return last && last.t > 0 ? last.t : null;
  }

  /**
   * Elapsed seconds for `atMs`, never behind the newest sample: the Pi has no RTC, so the
   * wall clock can step backwards after a reboot before NTP sync.
   */
  private elapsedAt(atMs: number): number {
    const t = elapsedSeconds(this._batch!.chargeAt, atMs);
    const last = this.lastBatchT();
    return last !== null && t < last ? last : t;
  }

  private makeEvent(type: EventType, source: string, atMs: number, payload?: EventPayload): RoastEvent {
    const e: RoastEvent = {
      type,
      t: this.elapsedAt(atMs),
      bt: this._lastReading?.bt ?? null,
      et: this._lastReading?.et ?? null,
      source,
    };
    if (payload) e.payload = payload;
    return e;
  }

  /** `gap` holds null samples inserted before `sample` when the clock jumped forward. */
  addReading(r: Reading, atMs: number): { sample: Sample | null; gap: Sample[]; autoEvents: RoastEvent[] } {
    this._lastReading = r;
    if (!this.active || !this._batch) return { sample: null, gap: [], autoEvents: [] };

    const clockT = elapsedSeconds(this._batch.chargeAt, atMs);
    const lastT = this.lastBatchT();
    let t = clockT;
    const gap: Sample[] = [];
    if (lastT !== null && clockT <= lastT) {
      t = round1(lastT + 1); // clock stepped back: keep the time axis increasing
    } else if (lastT !== null && clockT - lastT > GAP_FILL_SEC) {
      for (let g = round1(lastT + 1); g < clockT; g = round1(g + 1)) {
        gap.push({ t: g, bt: null, et: null, ror: null }); // clock jumped forward: mark the gap
      }
    }
    for (const g of gap) this._samples.push(g); // not push(...gap): a long gap overflows the call stack
    const sample: Sample = { t, bt: r.bt, et: r.et, ror: null };
    if (r.extra) sample.extra = r.extra;
    this._samples.push(sample);
    sample.ror = computeRor(this._samples, this.opts.rorWindowSec);

    const autoEvents: RoastEvent[] = [];
    if (!this.has('TP')) {
      const tp = detectTurningPoint(this._samples, this.opts.tpRiseC, this.opts.tpConsecutive);
      if (tp) {
        const at = this._samples.find((s) => s.t === tp.t);
        const e: RoastEvent = { type: 'TP', t: tp.t, bt: tp.bt, et: at?.et ?? null, source: 'auto' };
        this._events.push(e);
        autoEvents.push(e);
      }
    }
    if (this._state === 'ROASTING' && shouldAutoDryEnd(r.bt, this.has('TP'), this.has('DRY_END'), this.opts.dryEndC)) {
      const e = this.makeEvent('DRY_END', 'auto', atMs);
      this._events.push(e);
      autoEvents.push(e);
    }
    return { sample, gap, autoEvents };
  }

  startBatch(
    meta: Omit<BatchMeta, 'endedAt' | 'status' | 'roastedKg'>,
    preCharge: Sample[],
  ): Result<{ event: RoastEvent }> {
    if (this.active) {
      return fail('INVALID_STATE', `cannot start a batch while ${this._state}`);
    }
    this._batch = { ...meta, roastedKg: null, endedAt: null, status: 'roasting' };
    this._samples = [...preCharge];
    this._events = [];
    this._state = 'ROASTING';
    const event = this.makeEvent('CHARGE', meta.operator, meta.chargeAt);
    this._events.push(event);
    return ok({ event });
  }

  mark(type: MarkType, source: string, atMs: number): Result<{ event: RoastEvent; replaced: RoastEvent | null }> {
    switch (type) {
      case 'TP':
      case 'DRY_END': {
        if (this._state !== 'ROASTING') return fail('INVALID_STATE', `cannot mark ${type} while ${this._state}`);
        const i = this._events.findIndex((e) => e.type === type);
        const replaced = i >= 0 ? this._events.splice(i, 1)[0]! : null;
        const event = this.makeEvent(type, source, atMs);
        this._events.push(event);
        return ok({ event, replaced });
      }
      case 'FC': {
        if (this.has('FC') && this.active) return fail('ALREADY_MARKED', 'first crack is already marked');
        if (this._state !== 'ROASTING') return fail('INVALID_STATE', `cannot mark FC while ${this._state}`);
        const event = this.makeEvent('FC', source, atMs);
        this._events.push(event);
        this._state = 'DEVELOPMENT';
        return ok({ event, replaced: null });
      }
      case 'SC': {
        if (this._state !== 'DEVELOPMENT') return fail('INVALID_STATE', `cannot mark SC while ${this._state}`);
        if (this.has('SC')) return fail('ALREADY_MARKED', 'second crack is already marked');
        const event = this.makeEvent('SC', source, atMs);
        this._events.push(event);
        return ok({ event, replaced: null });
      }
    }
  }

  /**
   * Moves a mark of this batch to `t` (seconds since Charge), adds it there, or takes it away (`t` null): see `editMark`.
   * Taking First Crack away puts a running batch back before it. Allowed while roasting and on the summary.
   */
  setMark(type: MarkType, t: number | null, source: string, atMs: number): Result<MarkChange[]> {
    if (!this._batch || (!this.active && this._batch.status !== 'dropped')) return fail('INVALID_STATE', `cannot change a mark while ${this._state}`);
    const live = this.active;
    const endT = live ? this.elapsedAt(atMs) : (this._events.find((e) => e.type === 'DROP')?.t ?? 0);
    const r = editMark({ events: this._events, samples: this._samples, endT }, { type, t, source }, this.opts, live);
    if (!r.ok) return r;
    this._events = r.value.events;
    if (live) this._state = this.has('FC') ? 'DEVELOPMENT' : 'ROASTING';
    return ok(r.value.changes);
  }

  gasAir(p: EventPayload, source: string, atMs: number): Result<{ event: RoastEvent }> {
    if (!this.active) return fail('INVALID_STATE', `cannot record gas/air while ${this._state}`);
    const event = this.makeEvent('GAS_AIR', source, atMs, { ...p });
    this._events.push(event);
    return ok({ event });
  }

  note(text: string, source: string, atMs: number): Result<{ event: RoastEvent }> {
    if (!this.active) return fail('INVALID_STATE', `cannot add a note while ${this._state}`);
    const event = this.makeEvent('NOTE', source, atMs, { text });
    this._events.push(event);
    return ok({ event });
  }

  /** `leftAt`: when the beans were seen to leave (seconds since Charge), if that was before the press. */
  drop(source: string, atMs: number, leftAt: number | null = null): Result<{ event: RoastEvent; summary: BatchSummary }> {
    if (!this.active) return fail('INVALID_STATE', `cannot drop while ${this._state}`);
    const event: RoastEvent = leftAt === null ? this.makeEvent('DROP', source, atMs) : { type: 'DROP', t: leftAt, ...curveAt(this._samples, leftAt), source };
    this._events.push(event);
    this._batch = { ...this._batch!, status: 'dropped', endedAt: leftAt === null ? atMs : this._batch!.chargeAt + leftAt * 1000 };
    this._state = 'SUMMARY';
    return ok({ event, summary: summarize(this._batch, this._events) });
  }

  abort(source: string, atMs: number): Result<{ event: RoastEvent }> {
    if (!this.active) return fail('INVALID_STATE', `cannot abort while ${this._state}`);
    const event = this.makeEvent('ABORT', source, atMs);
    this._events.push(event);
    this._batch = { ...this._batch!, status: 'aborted', endedAt: atMs };
    this._state = 'IDLE';
    return ok({ event });
  }

  dismissSummary(): Result<null> {
    if (this._state !== 'SUMMARY') return fail('INVALID_STATE', `no summary to dismiss while ${this._state}`);
    this._state = 'IDLE';
    return ok(null);
  }

  /**
   * Changes what the operator named the batch: the material detail, its species or the green weight. Allowed in any state that
   * has a batch (roasting, on the summary, aborted), since a name is often fixed after the roast. A species of null clears it.
   * Roll back with `checkpoint()`/`rollback()` like every other change.
   */
  amendBatch(patch: { lot?: string; species?: Species | null; weightKg?: number }): Result<BatchMeta> {
    if (!this._batch) return fail('INVALID_STATE', 'no batch to change');
    const next: BatchMeta = { ...this._batch };
    if (patch.lot !== undefined) next.lot = patch.lot;
    if (patch.weightKg !== undefined) next.weightKg = patch.weightKg;
    if (patch.species === null) delete next.species; // absent, like a batch that never had one
    else if (patch.species !== undefined) next.species = patch.species;
    this._batch = next;
    return ok({ ...next });
  }

  /** Rebuild state after a daemon restart from persisted rows. */
  restore(meta: BatchMeta, samples: Sample[], events: RoastEvent[]): void {
    this._batch = { ...meta };
    this._samples = [...samples];
    this._events = [...events];
    const has = (t: EventType) => events.some((e) => e.type === t);
    this._state = has('DROP') ? 'SUMMARY' : has('ABORT') ? 'IDLE' : has('FC') ? 'DEVELOPMENT' : 'ROASTING';
    const last = samples[samples.length - 1];
    if (last) this._lastReading = { bt: last.bt, et: last.et };
  }

  /** Snapshot of the mutable session state, for `rollback` when a command's persistence fails. */
  checkpoint(): EngineCheckpoint {
    return {
      state: this._state,
      batch: this._batch ? { ...this._batch } : null,
      events: [...this._events],
      // Samples are append-only, so a length is enough; the array itself is kept because
      // startBatch replaces it.
      samples: this._samples,
      samplesLength: this._samples.length,
    };
  }

  /** Undo every mutation since `cp` was taken. */
  rollback(cp: EngineCheckpoint): void {
    this._state = cp.state;
    this._batch = cp.batch ? { ...cp.batch } : null;
    this._events = [...cp.events];
    this._samples = cp.samples;
    this._samples.length = cp.samplesLength;
  }

  /**
   * Live development time ratio in percent (0..100) from FC until the roast ends; same unit as `BatchSummary.dtr`.
   * After Drop or Abort there is none: the finished batch's own figure is in its summary.
   */
  liveDtr(atMs: number): number | null {
    const fc = this._events.find((e) => e.type === 'FC');
    if (!this.active || !fc || !this._batch) return null;
    const t = this.elapsedAt(atMs);
    return t > 0 ? ((t - fc.t) / t) * 100 : null;
  }
}
