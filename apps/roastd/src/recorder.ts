import {
  addToPlan,
  beansStillIn,
  changePlanItem,
  computeRor,
  curveAt,
  dropLimits,
  detectBeansIn,
  detectBeansOut,
  editMark,
  elapsedSeconds,
  formatBatchId,
  isRoasting,
  nextOfPlan,
  planFor,
  removeFromPlan,
  returnToPlan,
  SessionEngine,
  summarize,
  takeFromPlan,
  type BatchMeta,
  type BatchSummary,
  type Coffee,
  type EngineCheckpoint,
  type EngineOptions,
  type ErrorCode,
  type MarkChange,
  type Phase,
  type Plan,
  type Reading,
  type Result,
  type RoastEvent,
  type Sample,
  type SessionState,
  type Species,
} from '@roast/core';
import { isPlaceholderLot, type Changeover, type Command, type LiveSample, type SetMarkResult } from '@roast/protocol';
import type { Store } from './store.js';

const RING_MS = 30 * 60_000;
const PRE_CHARGE_MS = 60_000;
const MAX_RESUME_GAP_SEC = 30 * 60;
/** A dropped batch's summary screen survives a restart for this long, unless dismissed. */
const SUMMARY_RESTORE_MS = 12 * 3600_000;
/** The next beans start their batch by themselves this long after a Drop; later, Charge is pressed. */
const NEXT_BEANS_MS = 10 * 60_000;
/** After an Abort the beans may stay in the drum to the end of their roast: the next ones start their batch this long after it. */
const NEXT_AFTER_ABORT_MS = 45 * 60_000;
/** A roast day that nobody ended is over this long after its last batch (or its start). */
const DAY_IDLE_MS = 3 * 3600_000;
/** Readings looked at while beans may still be in the drum: too few to hold a rise of the roast itself. */
const IN_ALONE = 7;
/** Beans cannot leave and others go in within this time. */
const ONE_FALL_SEC = 8;
/** Drop and Abort are refused this long after the Charge of a batch that roastd started: the press was meant for the one before. */
const LATE_PRESS_MS = 120_000;
/** No roast is over this soon after its Charge (seconds), whatever a probe says. */
const MIN_ROAST_SEC = 240;
/** After "not so", BT must climb this far (°C) again before the beans can be seen to leave once more. */
const REARM_RISE_C = 3;
/** Settings key: the batches `Changeover` is about, so that a restart does not forget them. */
const CHANGEOVER = 'changeover';
const PLAN = 'plan';
const DAY = 'day';

/** A roast day under way: who started it, and when. */
export type RoastDay = { at: number; operator: string };

/** The batch before was ended (`rejoin`) and this one started from the curve; nobody has said yet whether that is right. */
type Swap = { prevId: string; nextId: string; rejoin: boolean };

// The placeholder rule is written once, in the protocol package, so the daemon and the screens cannot disagree about it.
export { isPlaceholderLot };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (code: ErrorCode, message: string): Result<never> => ({ ok: false, code, message });
/** The local day of `at`, as the plan names it. */
const dayOf = (at: number): string => {
  const d = new Date(at);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
const round1 = (v: number) => Math.round(v * 10) / 10;

/** A reading of the idle trace as a sample of the batch charged at `chargeAt`. */
const fromRing = (s: LiveSample, chargeAt: number): Sample => ({ t: elapsedSeconds(chargeAt, s.at), bt: s.bt, et: s.et, ror: s.ror, ...(s.extra && { extra: s.extra }) });

/** The commands that change what is recorded. */
export type RecordCommand = Extract<
  Command,
  { cmd: 'start_batch' | 'mark' | 'set_mark' | 'set_drop' | 'gas_air' | 'note' | 'drop' | 'abort' | 'dismiss_summary' | 'set_roasted_weight' | 'update_batch' | 'changeover' | 'plan' | 'day' }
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
  /** What roastd did by itself on this reading, in order: ended a batch, started the next. */
  applied: Applied[];
  /** `changeover()` is different now. */
  changeoverChanged: boolean;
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
  /** Runs inside the transaction that takes a Drop back. */
  noteUndrop?: (batchId: string) => void;
  /** The weight of a batch that roastd starts when none was ever given. */
  defaultWeightKg: () => number;
  /** End and start batches from the curve. Default true. */
  autoChangeover?: boolean;
}

/**
 * Records batches. It holds the session engine, the idle trace, the samples not yet written and the open batch in the
 * store, and keeps them in step: a command either lands in both the engine and the store, or in neither.
 */
export class Recorder {
  private readonly engine: SessionEngine;
  private ring: LiveSample[] = [];
  private pending: Sample[] = [];
  /** The beans of the running batch seem to have left. */
  private out: { t: number; bt: number } | null = null;
  /** Someone said they had not: the lowest BT since, from which it must climb before they can be seen to leave again. */
  private rearm: number | null = null;
  private swap: Swap | null = null;
  /** The running batch that roastd started, whether or not someone confirmed it. */
  private autoStarted: string | null = null;
  private started: RoastDay | null;
  /** When the last batch before this start of roastd ended. */
  private endedBefore = 0;
  /** With no batch open: the beans of an aborted batch, or the heat of an empty drum, seem to have left. */
  private idleOut: { since: number; t: number; bt: number } | null = null;

  constructor(private readonly deps: RecorderDeps) {
    this.engine = new SessionEngine(deps.engine);
    this.started = deps.store.getSetting<RoastDay | null>(DAY) ?? null;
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
    if (!sample) return { sample: entry, events: [], dtr: this.engine.liveDtr(at), ...this.watchIdle(at) };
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
    const seen = this.watchRoast(at);
    const shown = this.engine.samples.at(-1) ?? sample; // the curve may have become that of the next batch
    const live: LiveSample = { at, t: shown.t, bt: sample.bt, et: sample.et, ror: sample.ror, ...(sample.extra && { extra: sample.extra }) };
    return { sample: live, events: autoEvents, dtr: this.engine.liveDtr(at), ...seen };
  }

  // ---- the roast day and its plan ----------------------------------------------------

  /** The roast day under way at `now`, or null. */
  day(now: number): RoastDay | null {
    if (!this.started) return null;
    const last = Math.max(this.started.at, this.endedBefore, this.engine.batch?.endedAt ?? 0);
    return this.roasting || now - last < DAY_IDLE_MS ? this.started : null;
  }

  plan(now: number): Plan {
    return planFor(this.deps.store.getSetting<Plan | null>(PLAN), dayOf(now));
  }

  /** What the next batch is unless someone says otherwise: the plan, then the coffee and weight of the last one. */
  nextCoffee(now: number): Coffee {
    const { store, defaultWeightKg } = this.deps;
    const planned = nextOfPlan(this.plan(now));
    if (planned) return { lot: planned.lot, species: planned.species, weightKg: planned.weightKg };
    return {
      lot: store.getSetting<string>('nextLot') ?? `Batch-${store.countBatches() + 1}`,
      species: store.getSetting<Species | null>('nextSpecies') ?? null,
      weightKg: store.getSetting<number>('lastWeightKg') ?? defaultWeightKg(),
    };
  }

  private changePlan(cmd: Extract<RecordCommand, { cmd: 'plan' }>, now: number): Result<Applied> {
    let plan = this.plan(now);
    if (cmd.action === 'add') {
      const { lot, species, weightKg, count, next } = cmd;
      const id = `c${Math.max(0, ...plan.items.map((i) => Number(i.id.slice(1)))) + 1}`;
      plan = addToPlan(plan, { lot, species, weightKg }, count, next, id);
    } else {
      const item = plan.items.find((i) => i.id === cmd.id);
      if (!item || (cmd.action === 'next' && item.left === 0)) {
        return { ok: false, code: 'NOT_FOUND', message: `${cmd.id} is not on the plan`, reason: 'plan_item_gone' };
      }
      if (cmd.action === 'remove') plan = removeFromPlan(plan, cmd.id);
      else if (cmd.action === 'next') plan = { ...plan, nextId: cmd.id };
      else if (cmd.action === 'set') plan = changePlanItem(plan, cmd.id, { ...(cmd.left !== undefined && { left: cmd.left }), ...(cmd.weightKg !== undefined && { weightKg: cmd.weightKg }) });
    }
    this.deps.store.setSetting(PLAN, plan);
    return ok({ reply: null, pushState: false, pushSnapshot: true });
  }

  /** When someone ended the roast day. */
  private closedAt = 0;

  private changeDay(action: 'start' | 'end', source: string, now: number): Result<Applied> {
    let done: Applied = { reply: null, pushState: false, pushSnapshot: true };
    if (action === 'end' && this.roasting) {
      if (!this.out) return { ok: false, code: 'INVALID_STATE', message: 'the beans are still in the drum: Drop first', reason: 'day_still_roasting' };
      const dropped = this.apply({ cmd: 'drop' }, source, now);
      if (!dropped.ok) return dropped;
      done = dropped.value;
    }
    const day = action === 'start' ? (this.day(now) ?? { at: now, operator: source }) : null;
    this.deps.store.setSetting(DAY, day);
    this.started = day;
    this.closedAt = action === 'end' ? now : 0;
    this.idleOut = null;
    return ok(done);
  }

  // ---- from one batch to the next, by the curve --------------------------------------

  /** What screens show of it. */
  changeover(): Changeover | null {
    if (this.out && this.roasting) return { kind: 'out', ...this.out };
    const next = this.engine.batch;
    if (!this.swap || !this.roasting || this.swap.nextId !== next?.id) return null;
    const prev = this.deps.store.getBatch(this.swap.prevId);
    const drop = prev?.events.find((e) => e.type === 'DROP');
    if (!prev || !drop) return null;
    const { prevId, rejoin } = this.swap;
    const charge = this.engine.events.find((e) => e.type === 'CHARGE');
    const chargeT = round1((next.chargeAt - prev.meta.chargeAt) / 1000);
    return { kind: 'swapped', prevId, dropT: drop.t, dropBt: drop.bt, chargeT, chargeBt: charge?.bt ?? null, rejoin, limits: this.changeoverLimits(prev, chargeT) };
  }

  /** The Drop comes after every mark of the batch that ends, and the Charge before every mark of the next and before now. */
  private changeoverLimits(prev: { events: RoastEvent[]; samples: Sample[] }, chargeT: number): { lo: number; hi: number } {
    const lastMark = prev.events.reduce((m, e) => (e.type === 'DROP' ? m : Math.max(m, e.t)), 0);
    const nextMark = this.engine.events.reduce((m, e) => (e.type === 'CHARGE' ? m : Math.min(m, e.t)), this.engine.samples.at(-1)?.t ?? 0);
    return { lo: Math.floor(lastMark) + 1, hi: Math.max(chargeT, Math.ceil(chargeT + nextMark) - 1) };
  }

  /** While a batch roasts: the beans leave, then the next ones go in. */
  private watchRoast(now: number): Pick<ReadingResult, 'applied' | 'changeoverChanged'> {
    const nothing = { applied: [], changeoverChanged: false };
    const { samples, events } = this.engine;
    if (this.deps.autoChangeover === false || (samples.at(-1)?.t ?? 0) < MIN_ROAST_SEC || !events.some((e) => e.type === 'DRY_END')) return nothing;
    const bt = samples.at(-1)?.bt ?? null;
    if (this.rearm !== null) {
      if (bt !== null) this.rearm = Math.min(this.rearm, bt);
      if (bt === null || bt < this.rearm + REARM_RISE_C) return nothing;
      this.rearm = null;
    }
    if (!this.out) {
      const found = detectBeansOut(samples);
      if (!found) return nothing;
      this.out = { t: this.afterMarks(found.t), bt: found.bt };
      return { applied: [], changeoverChanged: true };
    }
    if (beansStillIn(samples, this.out)) {
      this.out = null;
      return { applied: [], changeoverChanged: true };
    }
    const into = detectBeansIn(samples, this.out.t);
    if (!into) return nothing;
    const applied = this.startNext(this.engine.batch!.chargeAt + into.t * 1000, this.afterMarks(this.out.t), now);
    this.out = null;
    if (applied.length === 0) this.rearm = bt ?? 0; // it could not be written: Drop and Charge are pressed by hand
    return { applied, changeoverChanged: true };
  }

  /** With no batch open: the next beans go in and nobody has pressed Charge. */
  private watchIdle(now: number): Pick<ReadingResult, 'applied' | 'changeoverChanged'> {
    const nothing = { applied: [], changeoverChanged: false };
    if (this.deps.autoChangeover === false || this.rearm !== null) return nothing;
    const since = this.waitingSince(now);
    if (since === null) return nothing;
    const recent = this.ring.filter((s) => s.at > since).map((s) => ({ t: (s.at - since) / 1000, bt: s.bt, et: s.et }));
    let into: { t: number } | null;
    if (this.engine.batch?.status === 'dropped' && this.engine.batch.endedAt === since) {
      into = detectBeansIn(recent, 0);
    } else {
      // Beans may still be in the drum: until something has left it, only the steep fall of cold beans counts.
      if (this.idleOut?.since !== since || beansStillIn(recent, this.idleOut)) this.idleOut = null;
      into = detectBeansIn(recent.slice(-IN_ALONE), 0) ?? (this.idleOut && detectBeansIn(recent, this.idleOut.t));
      const out = this.idleOut ?? detectBeansOut(recent);
      // No time for beans to leave and others to go in: it is one fall, of the beans that go in, from its very top.
      if (into && out && recent.at(-1)!.t - out.t <= ONE_FALL_SEC) into = out;
      else if (!into && out) this.idleOut = { since, t: out.t, bt: out.bt };
    }
    if (!into) return nothing;
    const applied = this.startNext(since + into.t * 1000, null, now);
    if (applied.length === 0) this.rearm = 0;
    return { applied, changeoverChanged: applied.length > 0 };
  }

  /** From when on beans that go in start a batch, or null: Charge is pressed. */
  private waitingSince(now: number): number | null {
    const day = this.day(now);
    const last = this.engine.batch;
    if (!last || last.endedAt === null) return day && Math.max(day.at, this.endedBefore);
    if (day) return Math.max(day.at, last.endedAt);
    if (last.endedAt <= this.closedAt) return null; // the day was ended after it: nobody is roasting
    return now - last.endedAt <= (last.status === 'dropped' ? NEXT_BEANS_MS : NEXT_AFTER_ABORT_MS) ? last.endedAt : null;
  }

  /** `t`, or just after the last mark when one was pressed later than that. */
  private afterMarks(t: number): number {
    const last = this.engine.events.reduce((m, e) => (e.type === 'DROP' ? m : Math.max(m, e.t)), 0);
    return last < t ? t : round1(last + 1);
  }

  /**
   * Starts the batch whose beans went in at `chargeAt`, a few seconds ago: the next of the plan, or the same coffee again. First
   * ends the one before at `dropT`, unless it has ended already or there is none (null). All of it is written, or nothing.
   */
  private startNext(chargeAt: number, dropT: number | null, now: number): Applied[] {
    const { store } = this.deps;
    const cp = this.engine.checkpoint();
    const prev = this.engine.batch;
    const applied: Applied[] = [];
    const id = this.newBatchId(chargeAt);
    // After an Abort, or as the first of the day, there is no Drop to show or correct beside its Charge.
    const swap: Swap | null = prev && (dropT !== null || prev.status === 'dropped') ? { prevId: prev.id, nextId: id, rejoin: dropT !== null } : null;
    const day = this.day(now);
    const failed = this.persist('changeover', cp, () => {
      if (dropT !== null && prev) {
        this.flush();
        const intoT = (chargeAt - prev.chargeAt) / 1000;
        const drop = this.engine.drop('auto', now, Math.min(dropT, intoT));
        if (!drop.ok) throw new Error(drop.message);
        const { event, summary } = drop.value;
        const { endedAt } = this.engine.batch!;
        store.deleteSamplesAfter(prev.id, intoT); // from here on they are the next batch's
        store.insertEvent(prev.id, event);
        store.updateBatch(prev.id, { status: 'dropped', endedAt, summary });
        this.deps.noteDrop?.(prev.id);
        applied.push({
          reply: null,
          session: { kind: 'DROP', at: endedAt! },
          event: { event, replaced: null },
          pushState: false,
          pushSnapshot: false,
          after: { kind: 'dropped', batchId: prev.id },
        });
      }
      const { lot, species, weightKg } = this.nextCoffee(now);
      const operator = day?.operator ?? prev?.operator ?? '';
      const meta: BatchMeta = { id, lot, ...(species && { species }), weightKg, roastedKg: null, operator, profileId: prev?.profileId ?? this.deps.profileId, chargeAt, endedAt: null, status: 'roasting' };
      const samples = this.ring.filter((s) => s.at > chargeAt - PRE_CHARGE_MS).map((s) => fromRing(s, chargeAt));
      const event: RoastEvent = { type: 'CHARGE', t: 0, ...curveAt(samples, 0), source: 'auto' };
      store.createBatch(meta);
      store.replaceCurve(meta.id, samples, [event]);
      this.remember({ lot, species, weightKg });
      store.setSetting(PLAN, takeFromPlan(this.plan(now), id, { lot, species }));
      if (prev) store.setSetting('summaryDismissed', prev.id);
      store.setSetting(CHANGEOVER, swap);
      this.engine.restore(meta, samples, [event]);
      applied.push({
        reply: null,
        session: { kind: 'CHARGE', at: chargeAt },
        event: { event, replaced: null },
        pushState: true,
        pushSnapshot: true,
        after: { kind: 'started' },
      });
    });
    if (failed) return [];
    this.swap = swap;
    this.autoStarted = swap && id;
    this.idleOut = null;
    this.deps.log(`batch ${id} started from the curve${dropT === null || !prev ? '' : `, ${prev.id} ended`}`);
    return applied;
  }

  private answerChangeover(cmd: Extract<RecordCommand, { cmd: 'changeover' }>, source: string, now: number): Result<Applied> {
    const { store } = this.deps;
    const done: Applied = { reply: null, pushState: false, pushSnapshot: true };
    const gone = { ok: false, code: 'INVALID_STATE', message: 'there is no change of batches to answer', reason: 'changeover_gone' } as const;
    const seen = this.changeover();
    if (!seen) return gone;
    if (seen.kind === 'out') {
      if (cmd.action !== 'reject') return gone;
      this.out = null;
      this.rearm = this.engine.samples.at(-1)?.bt ?? 0;
      return ok(done);
    }
    if (cmd.action === 'confirm') {
      store.setSetting(CHANGEOVER, null);
      this.swap = null;
      return ok(done);
    }
    const cp = this.engine.checkpoint();
    const prev = store.getBatch(seen.prevId)!;
    const next = this.engine.batch!;
    const { samples, events } = this.engine;
    if (cmd.action !== 'adjust') {
      if (!seen.rejoin) return gone;
      const back = (t: number): number => round1(t + seen.chargeT);
      const lastT = prev.samples.at(-1)?.t ?? 0;
      const curve = [...prev.samples, ...samples.map((s) => ({ ...s, t: back(s.t) })).filter((s) => s.t > lastT + 0.5)];
      // What the operator wrote meanwhile stays; marks of a batch that never was do not.
      const written = events.filter((e) => e.type === 'NOTE' || e.type === 'GAS_AIR').map((e) => ({ ...e, t: back(e.t) }));
      const kept = [...prev.events.filter((e) => e.type !== 'DROP'), ...written];
      const meta: BatchMeta = { ...prev.meta, status: 'roasting', endedAt: null };
      const failed = this.persist(cmd.cmd, cp, () => {
        store.deleteBatch(next.id);
        store.setSetting(PLAN, returnToPlan(this.plan(now), next.id));
        store.replaceCurve(meta.id, curve, kept);
        store.updateBatch(meta.id, { status: 'roasting', endedAt: null, summary: null });
        store.setSetting(CHANGEOVER, null);
        this.deps.noteUndrop?.(meta.id);
        this.pending.length = 0; // they are in `curve`
        this.engine.restore(meta, curve, kept);
      });
      if (failed) return failed;
      this.swap = null;
      this.autoStarted = null;
      this.rearm = curve.at(-1)?.bt ?? 0;
      return ok({ ...done, session: { kind: 'CHARGE', at: meta.chargeAt }, pushState: true });
    }

    const { dropT, chargeT } = cmd;
    const { lo, hi } = seen.limits;
    if (dropT < lo || dropT > chargeT || chargeT > hi) {
      return { ok: false, code: 'BAD_REQUEST', message: `the Drop must lie from ${lo} s to the Charge, and the Charge at ${hi} s at the latest`, reason: 'changeover_out_of_range' };
    }
    const by = round1(chargeT - seen.chargeT);
    const all = [...prev.samples, ...samples.filter((s) => s.t > 0).map((s) => ({ ...s, t: round1(s.t + seen.chargeT) }))];
    const prevCurve = all.filter((s) => s.t <= chargeT);
    const drop: RoastEvent = { type: 'DROP', t: dropT, ...curveAt(all, dropT), source };
    const prevEvents = [...prev.events.filter((e) => e.type !== 'DROP'), drop];
    const nextCurve = all.filter((s) => s.t > chargeT - PRE_CHARGE_MS / 1000).map((s) => ({ ...s, t: round1(s.t - chargeT) }));
    const charge: RoastEvent = { type: 'CHARGE', t: 0, ...curveAt(nextCurve, 0), source: by === 0 ? 'auto' : source };
    const nextEvents = [charge, ...events.filter((e) => e.type !== 'CHARGE').map((e) => ({ ...e, t: round1(e.t - by) }))];
    const meta: BatchMeta = { ...next, chargeAt: next.chargeAt + by * 1000 };
    const edit = (batchId: string, field: 'DROP' | 'CHARGE', from: number, to: number): void => {
      if (from !== to) store.insertEdit({ batchId, field, oldValue: String(from), newValue: String(to), editedBy: source, at: now });
    };
    const failed = this.persist(cmd.cmd, cp, () => {
      store.replaceCurve(prev.meta.id, prevCurve, prevEvents);
      store.updateBatch(prev.meta.id, { endedAt: prev.meta.chargeAt + dropT * 1000, summary: summarize(prev.meta, prevEvents) });
      store.replaceCurve(meta.id, nextCurve, nextEvents);
      store.updateBatch(meta.id, { chargeAt: meta.chargeAt });
      edit(prev.meta.id, 'DROP', seen.dropT, dropT);
      edit(meta.id, 'CHARGE', 0, by); // seconds from where it was
      store.setSetting(CHANGEOVER, null);
      this.pending.length = 0; // they are in `nextCurve`
      this.engine.restore(meta, nextCurve, nextEvents);
    });
    if (failed) return failed;
    this.swap = null;
    return ok({ ...done, session: { kind: 'CHARGE', at: meta.chargeAt }, pushState: true, after: { kind: 'remarked', batchId: prev.meta.id } });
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
    this.endedBefore = store.listBatches(1)[0]?.endedAt ?? 0;
    if (!open) {
      this.restoreSummary(now);
      return null;
    }
    const swap = store.getSetting<Swap | null>(CHANGEOVER) ?? null;
    if (swap?.nextId === open.id) {
      this.swap = swap;
      this.autoStarted = open.id;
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
      case 'changeover':
        return this.answerChangeover(cmd, source, now);

      case 'plan':
        return this.changePlan(cmd, now);

      case 'day':
        return this.changeDay(cmd.action, source, now);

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

      case 'set_drop':
        return this.setDrop(cmd, source, now);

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
        const late = this.meantForLast(now);
        if (late) return late;
        const cp = this.engine.checkpoint();
        const r = this.engine.drop(source, now, this.out && this.afterMarks(this.out.t));
        if (!r.ok) return r;
        const b = this.engine.batch!;
        const endedAt = b.endedAt!;
        const failed = this.persist(cmd.cmd, cp, () => {
          this.flush();
          store.insertEvent(b.id, r.value.event);
          store.updateBatch(b.id, { status: 'dropped', endedAt, summary: r.value.summary });
          this.deps.noteDrop?.(b.id);
        });
        if (failed) return failed;
        this.forgetChangeover();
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
        const late = this.meantForLast(now);
        if (late) return late;
        const cp = this.engine.checkpoint();
        const r = this.engine.abort(source, now);
        if (!r.ok) return r;
        const b = this.engine.batch!;
        const failed = this.persist(cmd.cmd, cp, () => {
          this.flush();
          store.insertEvent(b.id, r.value.event);
          store.updateBatch(b.id, { status: 'aborted', endedAt: now });
          store.setSetting(PLAN, returnToPlan(this.plan(now), b.id));
        });
        if (failed) return failed;
        this.forgetChangeover();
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

  /** Moves the Drop of a finished batch: it was pressed late, or roastd saw the wrong moment. */
  private setDrop(cmd: Extract<RecordCommand, { cmd: 'set_drop' }>, source: string, now: number): Result<Applied> {
    const { store } = this.deps;
    const b = store.getBatch(cmd.batchId);
    if (!b) return fail('NOT_FOUND', `no batch ${cmd.batchId}`);
    const old = b.events.find((e) => e.type === 'DROP');
    if (b.meta.status !== 'dropped' || !old) return fail('INVALID_STATE', 'only a dropped batch has a Drop to move');
    if (cmd.t === old.t) return ok({ reply: null, pushState: false, pushSnapshot: false });
    const { lo, hi } = dropLimits(b);
    if (cmd.t < lo || cmd.t > hi) return { ok: false, code: 'BAD_REQUEST', message: `the Drop must lie from ${lo} to ${hi} s`, reason: 'mark_out_of_range' };
    const drop: RoastEvent = { type: 'DROP', t: cmd.t, ...curveAt(b.samples, cmd.t), source };
    const events = b.events.map((e) => (e === old ? drop : e));
    const inEngine = this.engine.batch?.id === cmd.batchId;
    const cp = this.engine.checkpoint();
    const failed = this.persist(cmd.cmd, cp, () => {
      store.replaceEvent(cmd.batchId, drop);
      store.updateBatch(cmd.batchId, { endedAt: b.meta.chargeAt + cmd.t * 1000, summary: summarize(b.meta, events) });
      store.insertEdit({ batchId: cmd.batchId, field: 'DROP', oldValue: String(old.t), newValue: String(cmd.t), editedBy: source, at: now });
      // The wait for the next beans counts from the end the engine knows; a corrected time must not make old readings new again.
      if (inEngine) this.engine.restore({ ...b.meta, endedAt: this.engine.batch!.endedAt }, b.samples, events);
    });
    if (failed) return failed;
    return ok({ reply: null, pushState: inEngine, pushSnapshot: true, after: { kind: 'remarked', batchId: cmd.batchId } });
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
      const plan = this.plan(now);
      if (plan.taken[cmd.batchId] !== undefined && (patch.lot !== undefined || patch.species !== undefined)) {
        // It was another coffee: the one it was taken for is still to roast.
        const coffee = { lot: patch.lot ?? b.meta.lot, species: patch.species !== undefined ? patch.species : (b.meta.species ?? null) };
        store.setSetting(PLAN, takeFromPlan(returnToPlan(plan, cmd.batchId), cmd.batchId, coffee));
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
    const id = this.newBatchId(now);
    const preCharge = this.ring.filter((s) => s.at > now - PRE_CHARGE_MS).map((s) => fromRing(s, now));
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
      this.remember({ lot: cmd.lot, species: cmd.species ?? null, weightKg: cmd.weightKg });
      store.setSetting(PLAN, takeFromPlan(this.plan(now), id, { lot: cmd.lot, species: cmd.species ?? null }));
      if (leaving !== null) store.setSetting('summaryDismissed', leaving);
    });
    if (failed) return failed;
    this.forgetChangeover();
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
   * What the next Charge starts with when the plan has nothing. A placeholder lot forgets the remembered name (the snapshot goes
   * back to Batch-N), so the next card never pairs an old detail with this batch's species; no species is remembered as none.
   */
  private remember({ lot, species, weightKg }: Coffee): void {
    const { store } = this.deps;
    store.setSetting('lastWeightKg', weightKg);
    store.setSetting('nextLot', isPlaceholderLot(lot) ? null : lot);
    store.setSetting('nextSpecies', species);
  }

  /** The refusal of a Drop or Abort pressed so soon after roastd changed the batch that it was meant for the one before. */
  private meantForLast(now: number): Result<never> | null {
    const running = this.engine.batch;
    if (!this.roasting || running === null || running.id !== this.autoStarted || now - running.chargeAt >= LATE_PRESS_MS) return null;
    return { ok: false, code: 'INVALID_STATE', message: `${running.id} has only just started: the batch before it is already ended`, reason: 'just_changed_over' };
  }

  /** A batch ended or was started by hand: what was seen of the one before is settled. */
  private forgetChangeover(): void {
    this.out = this.rearm = this.swap = this.autoStarted = null;
  }

  /** The id of a batch charged at `at`: the prefix, the day and the next number of that day. */
  private newBatchId(at: number): string {
    const d = new Date(at);
    const date = { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
    const prefix = this.deps.prefix();
    const ymd = formatBatchId('', date, 0).slice(1, 9);
    return formatBatchId(prefix, date, this.deps.store.nextSeq(prefix, ymd));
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
