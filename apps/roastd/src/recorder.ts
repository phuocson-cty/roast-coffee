import {
  computeRor,
  editMark,
  elapsedSeconds,
  formatBatchId,
  isRoasting,
  SessionEngine,
  summarize,
  type BatchMeta,
  type BatchSummary,
  type EngineCheckpoint,
  type EngineOptions,
  type ErrorCode,
  type MarkChange,
  type Phase,
  type Reading,
  type Result,
  type RoastEvent,
  type Sample,
  type SessionState,
  type Species,
} from '@roast/core';
import { isPlaceholderLot, type Command, type LiveSample, type SetMarkResult } from '@roast/protocol';
import type { Store } from './store.js';

const RING_MS = 30 * 60_000;
const PRE_CHARGE_MS = 60_000;
const MAX_RESUME_GAP_SEC = 30 * 60;
/** A dropped batch's summary screen survives a restart for this long, unless dismissed. */
const SUMMARY_RESTORE_MS = 12 * 3600_000;

// The placeholder rule is written once, in the protocol package, so the daemon and the screens cannot disagree about it.
export { isPlaceholderLot };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (code: ErrorCode, message: string): Result<never> => ({ ok: false, code, message });
const round1 = (v: number) => Math.round(v * 10) / 10;

/** The commands that change what is recorded. */
export type RecordCommand = Extract<
  Command,
  { cmd: 'start_batch' | 'mark' | 'set_mark' | 'gas_air' | 'note' | 'drop' | 'abort' | 'dismiss_summary' | 'set_roasted_weight' | 'update_batch' }
>;

/** What a recorded command changed. Everything is already in the store; the caller tells the outside world. */
export interface Applied {
  /** What the command answers with. */
  reply: unknown;
  /** The driver should hear that a batch was charged, dropped or aborted. */
  session?: { kind: 'CHARGE' | 'DROP' | 'ABORT'; at: number };
  event?: { event: RoastEvent; replaced: RoastEvent | null };
  /** Clients need the new state, batch and summary. */
  pushState: boolean;
  /** Clients need a whole new snapshot. */
  pushSnapshot: boolean;
  /** Work that follows outside recording: files and mail. */
  after?: { kind: 'started' } | { kind: 'dropped'; batchId: string } | { kind: 'weighed'; batchId: string } | { kind: 'edited'; batchId: string } | { kind: 'remarked'; batchId: string };
}

export interface ReadingResult {
  /** The reading as clients show it: `t` is null until a batch runs. */
  sample: LiveSample;
  /** Marks the engine made by itself, already stored. */
  events: RoastEvent[];
  dtr: number | null;
}

export interface RecorderDeps {
  store: Store;
  engine: EngineOptions;
  profileId: string;
  /** The batch id prefix of this moment: it follows the roastery settings. */
  prefix: () => string;
  log: (msg: string) => void;
  /** Runs inside the transaction that records a Drop, for what must not be lost apart from it. Must not throw. */
  noteDrop?: (batchId: string) => void;
}

/**
 * Records batches. It holds the session engine, the idle trace, the samples not yet written and the open batch in the
 * store, and keeps them in step: a command either lands in both the engine and the store, or in neither.
 */
export class Recorder {
  private readonly engine: SessionEngine;
  private ring: LiveSample[] = [];
  private pending: Sample[] = [];

  constructor(private readonly deps: RecorderDeps) {
    this.engine = new SessionEngine(deps.engine);
  }

  /** No batch is roasting. */
  get idle(): boolean {
    return !isRoasting(this.engine.state);
  }

  /** The batch and summary as clients should see them (the store has the latest roasted weight). */
  current(): { state: SessionState; phase: Phase; batch: BatchMeta | null; summary: BatchSummary | null } {
    const { state, phase, batch: b } = this.engine;
    if (state === 'IDLE' || !b) return { state, phase, batch: null, summary: null };
    if (state === 'SUMMARY') {
      const stored = this.deps.store.getBatch(b.id);
      if (stored) return { state, phase, batch: stored.meta, summary: stored.summary ?? summarize(stored.meta, stored.events) };
      return { state, phase, batch: b, summary: summarize(b, this.engine.events) };
    }
    return { state, phase, batch: b, summary: null };
  }

  get roasting(): boolean {
    return isRoasting(this.engine.state);
  }

  /** The wall clock was corrected between batches: the idle trace moves with it. */
  shiftPreview(ms: number): void {
    for (const s of this.ring) s.at += ms;
  }

  /** The curve and marks of the batch on screen (empty when there is none), and the idle trace. */
  trace(): { samples: Sample[]; events: RoastEvent[]; preview: LiveSample[] } {
    const shown = this.engine.state !== 'IDLE' && this.engine.batch !== null;
    return {
      samples: shown ? [...this.engine.samples] : [],
      events: shown ? [...this.engine.events] : [],
      preview: [...this.ring],
    };
  }

  /** Takes one reading of the roaster, taken at `at`. */
  read(r: Reading, at: number): ReadingResult {
    const entry: LiveSample = { at, t: null, bt: r.bt, et: r.et, ror: null, ...(r.extra && { extra: r.extra }) };
    this.ring.push(entry);
    while (this.ring.length && this.ring[0]!.at <= at - RING_MS) this.ring.shift();
    const window = this.deps.engine.rorWindowSec;
    entry.ror = computeRor(this.ring.slice(-window - 1).map((s) => ({ t: s.at / 1000, bt: s.bt })), window);

    const { sample, gap, autoEvents } = this.engine.addReading(r, at);
    if (!sample) return { sample: entry, events: [], dtr: this.engine.liveDtr(at) };
    for (const g of gap) this.pending.push(g);
    this.pending.push(sample);
    for (const event of autoEvents) {
      try {
        this.deps.store.insertEvent(this.engine.batch!.id, event);
      } catch (err) {
        // the reading still goes out: the mark is on screen, but a restart would not bring it back
        this.deps.log(`could not store the ${event.type} mark of ${this.engine.batch!.id}: ${(err as Error).message}`);
      }
    }
    const live: LiveSample = { at, t: sample.t, bt: sample.bt, et: sample.et, ror: sample.ror, ...(sample.extra && { extra: sample.extra }) };
    return { sample: live, events: autoEvents, dtr: this.engine.liveDtr(at) };
  }

  /** Writes the samples gathered since the last write. */
  flush(): void {
    const batch = this.engine.batch;
    if (!batch || this.pending.length === 0) return;
    this.deps.store.appendSamples(batch.id, this.pending);
    this.pending.length = 0;
  }

  /**
   * At start: resumes the batch that was open when the daemon stopped, or brings back a summary nobody dismissed.
   * Answers with the charge time of a resumed batch, so the driver can be told.
   * `timeUnknown`: the Pi restarted and its clock cannot be trusted, so how long it was off cannot be told.
   */
  recover(now: number, { timeUnknown = false } = {}): { resumedChargeAt: number } | null {
    const { store, log } = this.deps;
    const open = store.getOpenBatch();
    if (!open) {
      this.restoreSummary(now);
      return null;
    }
    const data = store.getBatch(open.id)!;
    const lastT = data.samples.at(-1)?.t ?? 0;
    if (timeUnknown) {
      const t = Math.max(0, lastT);
      const text = 'auto-aborted: the Pi restarted and the time is unknown';
      store.insertEvent(open.id, { type: 'NOTE', t, bt: null, et: null, source: 'auto', payload: { text } });
      store.updateBatch(open.id, { status: 'aborted', endedAt: open.chargeAt + t * 1000 });
      log(`batch ${open.id} auto-aborted: the Pi restarted and its clock is not synchronized`);
      return null;
    }
    const nowT = elapsedSeconds(open.chargeAt, now);
    const gapSec = nowT - lastT;

    if (gapSec > MAX_RESUME_GAP_SEC) {
      const minutes = Math.round(gapSec / 60);
      store.insertEvent(open.id, {
        type: 'NOTE',
        t: nowT,
        bt: null,
        et: null,
        source: 'auto',
        payload: { text: `auto-aborted: roastd was down ${minutes} min` },
      });
      store.updateBatch(open.id, { status: 'aborted', endedAt: now });
      log(`batch ${open.id} auto-aborted after a ${minutes} min gap`);
      return null;
    }

    const fill: Sample[] = [];
    for (let t = round1(lastT + 1); t < nowT; t = round1(t + 1)) fill.push({ t, bt: null, et: null, ror: null });
    store.appendSamples(open.id, fill);
    this.engine.restore(open, [...data.samples, ...fill], data.events);
    log(`resumed batch ${open.id} after a ${Math.round(gapSec)} s gap`);
    return { resumedChargeAt: open.chargeAt };
  }

  /** No batch is open: bring back the newest dropped batch if its summary was never dismissed. */
  private restoreSummary(now: number): void {
    const { store, log } = this.deps;
    const latest = store.listBatches(1)[0];
    if (!latest || latest.status !== 'dropped') return;
    if (store.getSetting<string>('summaryDismissed') === latest.id) return;
    if (latest.endedAt === null || now - latest.endedAt >= SUMMARY_RESTORE_MS) return;
    const data = store.getBatch(latest.id)!;
    this.engine.restore(data.meta, data.samples, data.events);
    log(`restored the summary of batch ${latest.id}`);
  }

  /** Runs a command from `source` (the operator) at `now`. */
  apply(cmd: RecordCommand, source: string, now: number): Result<Applied> {
    const { store } = this.deps;
    const batchId = () => this.engine.batch!.id;

    switch (cmd.cmd) {
      case 'start_batch':
        return this.startBatch(cmd, source, now);

      case 'mark': {
        const cp = this.engine.checkpoint();
        const r = this.engine.mark(cmd.event, source, now);
        if (!r.ok) return r;
        const failed = this.persist(cmd.cmd, cp, () => {
          if (cmd.event === 'TP' || cmd.event === 'DRY_END') store.replaceEvent(batchId(), r.value.event);
          else store.insertEvent(batchId(), r.value.event);
        });
        if (failed) return failed;
        return ok({
          reply: { event: r.value.event },
          event: { event: r.value.event, replaced: r.value.replaced },
          pushState: cmd.event === 'FC',
          pushSnapshot: false,
        });
      }

      case 'set_mark':
        return this.setMark(cmd, source, now);

      case 'gas_air':
      case 'note': {
        const cp = this.engine.checkpoint();
        let r: Result<{ event: RoastEvent }>;
        if (cmd.cmd === 'note') {
          r = this.engine.note(cmd.text, source, now);
        } else {
          const payload: RoastEvent['payload'] = { text: cmd.text };
          if (cmd.gas !== undefined) payload.gas = cmd.gas;
          if (cmd.air !== undefined) payload.air = cmd.air;
          r = this.engine.gasAir(payload, source, now);
        }
        if (!r.ok) return r;
        const { event } = r.value;
        const failed = this.persist(cmd.cmd, cp, () => store.insertEvent(batchId(), event));
        if (failed) return failed;
        return ok({ reply: { event }, event: { event, replaced: null }, pushState: false, pushSnapshot: false });
      }

      case 'drop': {
        const cp = this.engine.checkpoint();
        const r = this.engine.drop(source, now);
        if (!r.ok) return r;
        const b = this.engine.batch!;
        const failed = this.persist(cmd.cmd, cp, () => {
          this.flush();
          store.insertEvent(b.id, r.value.event);
          store.updateBatch(b.id, { status: 'dropped', endedAt: now, summary: r.value.summary });
          this.deps.noteDrop?.(b.id);
        });
        if (failed) return failed;
        return ok({
          reply: { batchId: b.id, summary: r.value.summary },
          session: { kind: 'DROP', at: now },
          event: { event: r.value.event, replaced: null },
          pushState: true,
          pushSnapshot: true,
          after: { kind: 'dropped', batchId: b.id },
        });
      }

      case 'abort': {
        const cp = this.engine.checkpoint();
        const r = this.engine.abort(source, now);
        if (!r.ok) return r;
        const b = this.engine.batch!;
        const failed = this.persist(cmd.cmd, cp, () => {
          this.flush();
          store.insertEvent(b.id, r.value.event);
          store.updateBatch(b.id, { status: 'aborted', endedAt: now });
        });
        if (failed) return failed;
        return ok({
          reply: { batchId: b.id },
          session: { kind: 'ABORT', at: now },
          event: { event: r.value.event, replaced: null },
          pushState: true,
          pushSnapshot: true,
        });
      }

      case 'dismiss_summary': {
        const cp = this.engine.checkpoint();
        const dismissed = this.engine.batch?.id ?? null;
        const r = this.engine.dismissSummary();
        if (!r.ok) return r;
        const failed = this.persist(cmd.cmd, cp, () => store.setSetting('summaryDismissed', dismissed));
        if (failed) return failed;
        return ok({ reply: null, pushState: true, pushSnapshot: true });
      }

      case 'update_batch':
        return this.updateBatch(cmd, source, now);

      case 'set_roasted_weight': {
        const b = store.getBatch(cmd.batchId);
        if (!b) return fail('NOT_FOUND', `no batch ${cmd.batchId}`);
        if (b.meta.status === 'roasting') return fail('INVALID_STATE', 'the batch is still roasting');
        const summary = summarize({ ...b.meta, roastedKg: cmd.kg }, b.events);
        store.updateBatch(cmd.batchId, { roastedKg: cmd.kg, summary });
        return ok({
          reply: { summary },
          pushState: this.engine.state === 'SUMMARY' && this.engine.batch?.id === cmd.batchId,
          pushSnapshot: true,
          after: { kind: 'weighed', batchId: cmd.batchId },
        });
      }
    }
  }

  /**
   * Moves, adds or removes a mark of the running batch or of any dropped one. The batch the engine holds changes in the engine
   * and the store together; an older one in the store only. Each mark that changes leaves one row in the history.
   */
  private setMark(cmd: Extract<RecordCommand, { cmd: 'set_mark' }>, source: string, now: number): Result<Applied> {
    const { store, engine } = this.deps;
    const b = store.getBatch(cmd.batchId);
    if (!b) return fail('NOT_FOUND', `no batch ${cmd.batchId}`);
    if (b.meta.status === 'aborted') return fail('INVALID_STATE', 'the batch was aborted');
    const inEngine = this.engine.batch?.id === cmd.batchId;

    const cp = this.engine.checkpoint();
    let changes: MarkChange[];
    let events: readonly RoastEvent[];
    if (inEngine) {
      const r = this.engine.setMark(cmd.event, cmd.t, source, now);
      if (!r.ok) return r;
      changes = r.value;
      events = this.engine.events;
    } else {
      const endT = b.events.find((e) => e.type === 'DROP')?.t ?? 0;
      const r = editMark({ events: b.events, samples: b.samples, endT }, { type: cmd.event, t: cmd.t, source }, engine, false);
      if (!r.ok) return r;
      ({ changes, events } = r.value);
    }
    const reply: SetMarkResult = { by: source, changes };
    if (changes.length === 0) return ok({ reply, pushState: false, pushSnapshot: false });

    const dropped = b.meta.status === 'dropped';
    const failed = this.persist(cmd.cmd, cp, () => {
      for (const { type, from, to } of changes) {
        if (to) store.replaceEvent(cmd.batchId, to);
        else store.deleteEvent(cmd.batchId, type);
        store.insertEdit({
          batchId: cmd.batchId,
          field: type,
          oldValue: from && String(from.t),
          newValue: to && String(to.t),
          editedBy: source,
          at: now,
        });
      }
      if (dropped) store.updateBatch(cmd.batchId, { summary: summarize(b.meta, events) });
    });
    if (failed) return failed;
    return ok({
      reply,
      pushState: inEngine,
      pushSnapshot: true,
      ...(dropped && { after: { kind: 'remarked', batchId: cmd.batchId } }),
    });
  }

  /**
   * Edits a batch's material, species or green weight. The batch the engine holds changes in the engine and the store together
   * (one checkpoint, one transaction); any other batch changes in the store only. Every field that really changes leaves one row
   * in the history; a field given its present value leaves none.
   */
  private updateBatch(cmd: Extract<RecordCommand, { cmd: 'update_batch' }>, source: string, now: number): Result<Applied> {
    const { store } = this.deps;
    if (cmd.lot === undefined && cmd.species === undefined && cmd.weightKg === undefined) {
      return fail('BAD_REQUEST', 'nothing to change: give lot, species or weightKg');
    }
    const b = store.getBatch(cmd.batchId);
    if (!b) return fail('NOT_FOUND', `no batch ${cmd.batchId}`);

    const edits: Array<{ field: 'lot' | 'species' | 'weightKg'; oldValue: string | null; newValue: string | null }> = [];
    const patch: { lot?: string; species?: Species | null; weightKg?: number } = {};
    if (cmd.lot !== undefined && cmd.lot !== b.meta.lot) {
      patch.lot = cmd.lot;
      edits.push({ field: 'lot', oldValue: b.meta.lot, newValue: cmd.lot });
    }
    if (cmd.species !== undefined && cmd.species !== (b.meta.species ?? null)) {
      patch.species = cmd.species;
      edits.push({ field: 'species', oldValue: b.meta.species ?? null, newValue: cmd.species });
    }
    if (cmd.weightKg !== undefined && cmd.weightKg !== b.meta.weightKg) {
      patch.weightKg = cmd.weightKg;
      edits.push({ field: 'weightKg', oldValue: String(b.meta.weightKg), newValue: String(cmd.weightKg) });
    }
    if (edits.length === 0) return ok({ reply: { batchId: cmd.batchId, changed: [] }, pushState: false, pushSnapshot: false });

    // Only a dropped batch has a summary, and only the green weight is in it (weight loss).
    const summary = b.meta.status === 'dropped' && patch.weightKg !== undefined ? summarize({ ...b.meta, ...patch }, b.events) : undefined;
    // The newest batch speaks for the next Charge, by the rules of a start; editing an older one leaves it alone.
    const newest = store.listBatches(1)[0]?.id === cmd.batchId;
    const inEngine = this.engine.batch?.id === cmd.batchId;

    const cp = this.engine.checkpoint();
    if (inEngine) {
      const r = this.engine.amendBatch(patch);
      if (!r.ok) return r;
    }
    const failed = this.persist(cmd.cmd, cp, () => {
      store.updateBatch(cmd.batchId, { ...patch, ...(summary && { summary }) });
      for (const e of edits) store.insertEdit({ batchId: cmd.batchId, ...e, editedBy: source, at: now });
      if (newest && patch.weightKg !== undefined) store.setSetting('lastWeightKg', patch.weightKg);
      if (newest && (patch.lot !== undefined || patch.species !== undefined)) {
        const lot = patch.lot ?? b.meta.lot;
        store.setSetting('nextLot', isPlaceholderLot(lot) ? null : lot);
        store.setSetting('nextSpecies', patch.species !== undefined ? patch.species : (b.meta.species ?? null));
      }
    });
    if (failed) return failed;
    return ok({
      reply: { batchId: cmd.batchId, changed: edits.map((e) => e.field) },
      pushState: inEngine,
      pushSnapshot: true,
      after: { kind: 'edited', batchId: cmd.batchId },
    });
  }

  private startBatch(cmd: Extract<RecordCommand, { cmd: 'start_batch' }>, source: string, now: number): Result<Applied> {
    const { store, profileId } = this.deps;
    if (!this.idle) return fail('INVALID_STATE', `cannot start a batch while ${this.engine.state}`);
    this.flush();
    const d = new Date(now);
    const date = { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
    const prefix = this.deps.prefix();
    const ymd = formatBatchId('', date, 0).slice(1, 9);
    const id = formatBatchId(prefix, date, store.nextSeq(prefix, ymd));
    const preCharge: Sample[] = this.ring
      .filter((s) => s.at > now - PRE_CHARGE_MS)
      .map((s) => ({ t: elapsedSeconds(now, s.at), bt: s.bt, et: s.et, ror: s.ror, ...(s.extra && { extra: s.extra }) }));
    const cp = this.engine.checkpoint();
    const leaving = this.engine.state === 'SUMMARY' ? this.engine.batch!.id : null;
    const r = this.engine.startBatch(
      { id, lot: cmd.lot, ...(cmd.species && { species: cmd.species }), weightKg: cmd.weightKg, operator: source, profileId, chargeAt: now },
      preCharge,
    );
    if (!r.ok) return r;
    const failed = this.persist(cmd.cmd, cp, () => {
      store.createBatch(this.engine.batch!);
      store.appendSamples(id, preCharge);
      store.insertEvent(id, r.value.event);
      store.setSetting('lastWeightKg', cmd.weightKg);
      // What the next Charge starts with. A placeholder lot forgets the remembered name (the snapshot goes back to Batch-N), so
      // the next card never pairs an old detail with this batch's species; no species is remembered as none.
      store.setSetting('nextLot', isPlaceholderLot(cmd.lot) ? null : cmd.lot);
      store.setSetting('nextSpecies', cmd.species ?? null);
      if (leaving !== null) store.setSetting('summaryDismissed', leaving);
    });
    if (failed) return failed;
    return ok({
      reply: { batchId: id },
      session: { kind: 'CHARGE', at: now },
      event: { event: r.value.event, replaced: null },
      pushState: true,
      pushSnapshot: true,
      after: { kind: 'started' },
    });
  }

  /**
   * Runs a command's store writes in one transaction. If any write throws, the engine is rolled
   * back to `cp` and pending samples are restored, so engine and store never diverge. Returns
   * the failure to hand back to the caller, or null when everything was written.
   */
  private persist(cmd: string, cp: EngineCheckpoint, write: () => void): Result<never> | null {
    const pending = [...this.pending];
    try {
      this.deps.store.transaction(write);
      return null;
    } catch (err) {
      this.engine.rollback(cp);
      this.pending.length = 0;
      for (const s of pending) this.pending.push(s);
      this.deps.log(`command ${cmd} failed, engine rolled back: ${(err as Error).stack ?? String(err)}`);
      return fail('INTERNAL', (err as Error).message);
    }
  }
}
