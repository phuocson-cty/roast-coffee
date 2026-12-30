import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isRoasting, nextOfPlan, type Coffee, type ErrorCode, type FailureReason, type Reading, type Result, type RoastEvent } from '@roast/core';
import type { MachineProfile, RoasterDriver } from '@roast/drivers';
import {
  isPlaceholderLot,
  type Command,
  type DeviceStatus,
  type EmailStatus,
  type MachinesResult,
  type PortInfo,
  type ServerMessage,
  type Snapshot,
  type UpdateSettingsResult,
} from '@roast/protocol';
import { BatchClock } from './batchClock.js';
import type { Clock } from './clock.js';
import { batchPrefix, type Config } from './config.js';
import { listPorts } from './discovery.js';
import { LiveSettings, type SettingsChange } from './liveSettings.js';
import { batchCsv, batchTitle, writeBatchFile, writeBatchFiles, writeBatchJson } from '@roast/export';
import type { MailMessage } from './mail/compose.js';
import { ReportMail } from './mail/reportMail.js';
import { backupDue, localDateParts, runBackup } from './backup.js';
import { Recorder, type Applied, type RecordCommand } from './recorder.js';
import { Sampler } from './sampler.js';
import type { Store } from './store.js';

export interface DaemonDeps {
  config: Config;
  store: Store;
  driver: RoasterDriver;
  profile: MachineProfile;
  clock: Clock;
  clockSynced: () => Promise<boolean>;
  /** An id that changes when the machine restarts, or null when there is none to read. */
  bootId?: () => string | null;
  requestExit: () => void;
  log: (msg: string) => void;
  /** config.yaml. Without it settings are read-only. */
  configFile?: string;
  /** Machine profiles a patch may select. */
  profiles?: MachineProfile[];
  /** Serial port discovery for `list_machines`; defaults to scanning this machine. */
  listPorts?: () => PortInfo[];
  /** Sends one mail. Tests inject it; production builds an SMTP transport from the live settings on each send. */
  send?: (m: MailMessage) => Promise<void>;
  /** What went wrong while starting; clients show it. */
  warnings?: string[];
}

type TickMsg = Extract<ServerMessage, { type: 'tick' }>;
type EventMsg = Extract<ServerMessage, { type: 'event' }>;
type StateMsg = Extract<ServerMessage, { type: 'state' }>;
type SnapshotMsg = Extract<ServerMessage, { type: 'snapshot' }>;
type EmailStatusMsg = Extract<ServerMessage, { type: 'email_status' }>;

const FLUSH_MS = 5000;
/** How many coffees are offered to pick from. */
const RECENT_COFFEES = 6;
const CLOCK_CHECK_MS = 60_000;
const MAIL_TICK_MS = 15_000;
const BACKUP_CHECK_MS = 30 * 60_000;
const BACKUP_FIRST_CHECK_MS = 60_000;
/** stop() waits this long, at most, for the export chain and a running backup. */
const DRAIN_MS = 10_000;
/** After a restart of the Pi with a batch open, how long the clock may take to synchronize. */
const CLOCK_WAIT_MS = 60_000;
const CLOCK_WAIT_STEP_MS = 2000;
/** How long the same fault is not logged again. */
const REPEAT_LOG_MS = 10 * 60_000;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (code: ErrorCode, message: string, reason?: FailureReason): Result<never> => ({ ok: false, code, message, ...(reason && { reason }) });

/** `timedatectl` says the clock is NTP-synchronised. Non-Linux hosts are assumed synced. */
export function isClockSynced(): Promise<boolean> {
  if (process.platform !== 'linux') return Promise.resolve(true);
  return new Promise((resolve) => {
    execFile('timedatectl', ['show', '-p', 'NTPSynchronized', '--value'], (err, stdout) =>
      resolve(!err && stdout.trim() === 'yes'),
    );
  });
}

/**
 * The daemon: driver → sampler → recorder, plus broadcasts, mail, backups and settings.
 * It owns all roast state; clients only send commands and render what it emits.
 */
export class Roastd extends EventEmitter {
  private readonly recorder: Recorder;
  private sampler: Sampler | null = null;
  private device: DeviceStatus;
  private clockSyncedFlag = true;
  private flushTimer: unknown = null;
  private clockTimer: unknown = null;
  private mailTimer: unknown = null;
  private backupTimer: unknown = null;
  private backupFirstTimer: unknown = null;
  private backupBusy = false;
  /** The backup check that is running now, so stop() can wait for it. */
  private backupRun: Promise<void> | null = null;
  private readonly mail: ReportMail;
  private readonly settings: LiveSettings;
  /** Batch time: readings, button presses and recovery use it; timers, mail and backup use the wall clock. */
  private readonly time: BatchClock;
  private flushFailing = false;
  private readingFault: { message: string; at: number } | null = null;
  private backupSkipLogged = false;
  private exiting = false;
  private stopped = false;
  /** Export writes run one after another, so an older write never lands over a newer one. */
  /** Batches whose chart file waits for the roast to end: drawing it is synchronous and must not stall the sampler. */
  private readonly staleCharts = new Set<string>();
  private exportChain: Promise<void> = Promise.resolve();

  constructor(private readonly deps: DaemonDeps) {
    super();
    const b = deps.config.batch;
    this.recorder = new Recorder({
      store: deps.store,
      engine: { rorWindowSec: b.rorWindowSec, tpRiseC: b.tpRiseC, tpConsecutive: b.tpConsecutive, dryEndC: b.dryEndC },
      profileId: deps.profile.id,
      prefix: () => batchPrefix(deps.config),
      log: deps.log,
      noteDrop: (id) => this.mail.dropped(id),
      noteUndrop: (id) => this.mail.undropped(id),
      defaultWeightKg: () => this.settings.current.batch.defaultWeightKg,
      ...(deps.config.autoChangeover !== undefined && { autoChangeover: deps.config.autoChangeover }),
    });
    this.settings = new LiveSettings(deps.config, { ...(deps.configFile && { file: deps.configFile }), profiles: deps.profiles ?? [deps.profile] });
    this.mail = new ReportMail({
      store: deps.store,
      settings: () => this.settings.current,
      configDir: deps.configFile ? dirname(deps.configFile) : null,
      clock: deps.clock,
      canSend: () => this.idle(),
      exportsDone: () => this.exportChain,
      ...(deps.send && { send: deps.send }),
      onStatus: (s) => this.onEmailStatus(s),
      onQueueChange: () => this.emitSnapshot(),
      log: deps.log,
    });
    this.time = new BatchClock(deps.clock, () => this.recorder.roasting, (ms) => this.recorder.shiftPreview(ms));
    this.device = {
      status: 'disconnected',
      driver: deps.driver.kind,
      profile: deps.profile.id,
      port: deps.config.machine.port,
      lastReadingAt: null,
    };
  }

  override on(ev: 'tick', fn: (m: TickMsg) => void): this;
  override on(ev: 'event', fn: (m: EventMsg) => void): this;
  override on(ev: 'state', fn: (m: StateMsg) => void): this;
  override on(ev: 'snapshot', fn: (m: SnapshotMsg) => void): this;
  override on(ev: 'email_status', fn: (m: EmailStatusMsg) => void): this;
  override on(ev: string, fn: (...args: never[]) => void): this {
    return super.on(ev, fn as (...args: unknown[]) => void);
  }

  async start(): Promise<void> {
    const { driver, profile, config } = this.deps;
    this.stopped = false;
    this.settings.clearRestart();
    await this.recoverBatch();
    this.mail.recover();
    this.clockSyncedFlag = await this.deps.clockSynced();
    this.scheduleClockCheck();
    this.scheduleFlush();
    this.scheduleMail();
    this.scheduleBackup();
    this.sampler = new Sampler(driver, profile, config.machine.port, this.time, (r, at, d) => this.onReading(r, at, d));
    await this.sampler.start();
    this.deps.log(`roastd started: profile ${profile.id}, port ${config.machine.port}, state ${this.recorder.current().state}`);
  }

  /**
   * Resumes or closes the batch that was open at the last stop. A restart of roastd alone leaves the clock as it was. A
   * restart of the Pi may bring it back at the time of the power cut until the network is up, so an unsynchronized clock
   * is waited for, and without it the batch is closed rather than resumed on a guess.
   */
  private async recoverBatch(): Promise<void> {
    const { driver, store, bootId } = this.deps;
    const boot = bootId?.() ?? null;
    const rebooted = boot === null || store.getSetting<string>('bootId') !== boot;
    const timeUnknown = rebooted && store.getOpenBatch() !== null && !(await this.waitForClock());
    const resumed = this.recorder.recover(this.time.now(), { timeUnknown });
    if (boot !== null) store.setSetting('bootId', boot);
    if (resumed) driver.onSessionEvent?.('CHARGE', resumed.resumedChargeAt);
  }

  /** True once the clock is synchronized; false when it is still not after CLOCK_WAIT_MS. */
  private async waitForClock(): Promise<boolean> {
    const { clock, clockSynced, log } = this.deps;
    if (await clockSynced()) return true;
    log('a batch was open when the Pi stopped and the clock is not synchronized: waiting for it');
    const end = clock.monotonic() + CLOCK_WAIT_MS;
    while (clock.monotonic() < end) {
      await new Promise<void>((resolve) => {
        clock.setTimeout(resolve, CLOCK_WAIT_STEP_MS);
      });
      if (await clockSynced()) return true;
    }
    return false;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    const { clock } = this.deps;
    if (this.flushTimer !== null) clock.clearTimeout(this.flushTimer);
    if (this.clockTimer !== null) clock.clearTimeout(this.clockTimer);
    if (this.mailTimer !== null) clock.clearTimeout(this.mailTimer);
    if (this.backupTimer !== null) clock.clearTimeout(this.backupTimer);
    if (this.backupFirstTimer !== null) clock.clearTimeout(this.backupFirstTimer);
    this.flushTimer = this.clockTimer = this.mailTimer = this.backupTimer = this.backupFirstTimer = null;
    await this.sampler?.stop();
    this.flushSamples();
    await this.drain();
  }

  /**
   * Waits for the export chain and a running backup, for ten seconds at most (real time: a stuck disk must not hold the
   * shutdown). A restart deferred during a roast fires on the first SUMMARY tick, while the Drop's files are still being written.
   */
  private async drain(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, DRAIN_MS);
    });
    try {
      await Promise.race([Promise.all([this.exportChain, this.backupRun]).then(() => {}), limit]);
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- timers ---------------------------------------------------------------------

  private scheduleFlush(): void {
    if (this.stopped) return;
    this.flushTimer = this.deps.clock.setTimeout(() => {
      this.flushSamples();
      this.scheduleFlush();
    }, FLUSH_MS);
  }

  /** A failed write (full or failed SD card) keeps the samples for the next try; it must not stop the daemon. */
  private flushSamples(): void {
    try {
      this.recorder.flush();
    } catch (err) {
      if (!this.flushFailing) this.deps.log(`writing samples failed, they are kept and tried again: ${(err as Error).message}`);
      this.flushFailing = true;
      return;
    }
    if (this.flushFailing) this.deps.log('samples are being written again');
    this.flushFailing = false;
  }

  private scheduleClockCheck(): void {
    if (this.stopped) return;
    this.clockTimer = this.deps.clock.setTimeout(() => {
      void this.deps.clockSynced().then((v) => {
        if (v === this.clockSyncedFlag) return;
        this.clockSyncedFlag = v;
        try {
          this.emitSnapshot();
        } catch (err) {
          // an unhandled rejection would stop the daemon
          this.deps.log(`clock-sync snapshot failed: ${(err as Error).stack ?? String(err)}`);
        }
      });
      this.scheduleClockCheck();
    }, CLOCK_CHECK_MS);
  }

  private scheduleMail(): void {
    if (this.stopped) return;
    this.mailTimer = this.deps.clock.setTimeout(() => {
      void this.mail.tick(); // never rejects
      this.scheduleMail();
    }, MAIL_TICK_MS);
  }

  /** One check 60 s after start, then every 30 min. */
  private scheduleBackup(): void {
    if (this.stopped) return;
    this.backupFirstTimer = this.deps.clock.setTimeout(() => {
      this.backupFirstTimer = null;
      this.backupRun = this.backupCheck();
    }, BACKUP_FIRST_CHECK_MS);
    this.scheduleBackupInterval();
  }

  private scheduleBackupInterval(): void {
    if (this.stopped) return;
    this.backupTimer = this.deps.clock.setTimeout(() => {
      this.backupRun = this.backupCheck();
      this.scheduleBackupInterval();
    }, BACKUP_CHECK_MS);
  }

  /** Backs the database up when one is due. Never rejects: a failure is logged and the next check tries again. */
  private async backupCheck(): Promise<void> {
    if (this.stopped || this.backupBusy) return;
    if (!this.idle()) return; // not while a batch is roasting; the next check tries again
    this.backupBusy = true;
    try {
      const { clock, config, store } = this.deps;
      const synced = await this.deps.clockSynced();
      const dir = config.paths.backupsDir;
      const files = existsSync(dir) ? readdirSync(dir) : [];
      const now = new Date(clock.now());
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!synced && !this.backupSkipLogged) this.deps.log('backup skipped: the clock is not synchronized');
      this.backupSkipLogged = !synced;
      if (this.stopped || !this.idle() || !backupDue({ now, timeZone, clockSynced: synced, files })) return;
      const file = await runBackup(store, dir, localDateParts(now, timeZone).ymd);
      this.deps.log(`backup written: ${file}`);
    } catch (e) {
      this.deps.log(`backup failed: ${(e as Error).message}`);
    } finally {
      this.backupBusy = false;
    }
  }

  /** No batch is roasting: the only time a backup runs or a mail is built (the chart render is synchronous and would stall the sampler). */
  private idle(): boolean {
    return this.recorder.idle;
  }

  // ---- readings -------------------------------------------------------------------

  /** The sampler swallows what its consumer throws, so a fault here is logged: once, then every 10 minutes it lasts. */
  private onReading(r: Reading, at: number, device: DeviceStatus): void {
    try {
      this.handleReading(r, at, device);
    } catch (err) {
      const message = (err as Error).message;
      if (message === this.readingFault?.message && at - this.readingFault.at < REPEAT_LOG_MS) return;
      this.readingFault = { message, at };
      this.deps.log(`handling a reading failed: ${(err as Error).stack ?? message}`);
    }
  }

  private handleReading(r: Reading, at: number, device: DeviceStatus): void {
    this.device = device;
    const { sample, events, dtr, applied, changeoverChanged } = this.recorder.read(r, at);
    for (const event of events) this.emitEvent(event, null);
    for (const a of applied) this.publish(a);
    if (changeoverChanged && applied.length === 0) this.emitSnapshot();
    const { state, phase } = this.recorder.current();
    this.emit('tick', { type: 'tick', sample, state, phase, dtr, device } satisfies TickMsg);
    this.checkRestartPending();
  }

  /**
   * Checked once per tick, never inside a command: exiting mid-command would close the
   * socket before the client that pressed Drop receives its result.
   */
  private checkRestartPending(): void {
    if (this.exiting || !this.idle() || !this.settings.takeRestart()) return;
    this.exiting = true;
    this.deps.log('restart-pending: batch closed, exiting for restart');
    this.deps.requestExit();
  }

  // ---- commands -------------------------------------------------------------------

  async handle(cmd: Command, source: string): Promise<Result<unknown>> {
    try {
      return await this.dispatch(cmd, source);
    } catch (err) {
      this.deps.log(`command ${cmd.cmd} failed: ${(err as Error).stack ?? String(err)}`);
      return fail('INTERNAL', (err as Error).message);
    }
  }

  /** Tells the driver and the clients what a recorded command changed, then does what follows from it. */
  private publish(applied: Applied): Result<unknown> {
    const { session, event, pushState, pushSnapshot, after } = applied;
    if (session) this.deps.driver.onSessionEvent?.(session.kind, session.at);
    if (event) this.emitEvent(event.event, event.replaced);
    if (pushState) this.emitState();
    if (pushSnapshot) this.emitSnapshot();
    if (after?.kind === 'started') this.mail.charged();
    if (after?.kind === 'weighed') {
      this.exportBatch(after.batchId, 'json');
      this.mail.weighed(after.batchId);
    }
    // Ended by the curve, the next batch is already roasting: its chart waits, like that of a batch corrected meanwhile.
    if (after?.kind === 'remarked' || after?.kind === 'dropped') {
      if (this.idle()) this.exportBatch(after.batchId, 'all');
      else {
        this.exportBatch(after.batchId, 'data');
        this.staleCharts.add(after.batchId);
      }
    }
    // The charts left waiting by a mark corrected during the roast that has just ended.
    if (this.staleCharts.size > 0 && this.idle()) {
      for (const id of this.staleCharts) this.exportBatch(id, 'all');
      this.staleCharts.clear();
    }
    if (after?.kind === 'edited') this.exportBatch(after.batchId, 'json'); // JSON only: chart rendering is synchronous and must not stall the sampler during a roast; no mail
    return ok(applied.reply);
  }

  private record(cmd: RecordCommand, source: string): Result<unknown> {
    const r = this.recorder.apply(cmd, source, this.time.now());
    return r.ok ? this.publish(r.value) : r;
  }

  private dispatch(cmd: Command, source: string): Result<unknown> | Promise<Result<unknown>> {
    const { store, config } = this.deps;

    switch (cmd.cmd) {
      case 'start_batch':
      case 'mark':
      case 'set_mark':
      case 'set_drop':
      case 'changeover':
      case 'gas_air':
      case 'note':
      case 'drop':
      case 'abort':
      case 'dismiss_summary':
      case 'set_roasted_weight':
      case 'update_batch':
      case 'plan':
      case 'day':
        return this.record(cmd, source);

      case 'set_overlay': {
        if (cmd.batchId !== null && !store.getBatch(cmd.batchId)) return fail('NOT_FOUND', `no batch ${cmd.batchId}`);
        store.setSetting('overlayBatchId', cmd.batchId);
        this.emitSnapshot();
        return ok(null);
      }

      case 'list_batches':
        return ok(store.listBatches(cmd.limit ?? 20));

      case 'get_batch': {
        const b = store.getBatch(cmd.batchId);
        return b ? ok(b) : fail('NOT_FOUND', `no batch ${cmd.batchId}`);
      }

      case 'get_settings':
        return ok(this.settings.public());

      case 'list_machines':
        return ok(this.listMachines());

      case 'update_settings':
        return this.settingsChanged(this.settings.update(cmd.patch), cmd.cmd);

      case 'reset_settings':
        return this.settingsChanged(this.settings.reset({ roasting: !this.idle() }), cmd.cmd);

      case 'email':
        return this.mail.queue(cmd.batchId, cmd.to, cmd.locale);

      case 'email_day':
        return this.mail.queueDay(cmd.batchIds, cmd.to, cmd.locale);

      case 'test_email':
        return this.mail.test(cmd.to, cmd.locale);

      default:
        return fail('UNKNOWN_COMMAND', `unknown command ${(cmd as { cmd: string }).cmd}`);
    }
  }

  private onEmailStatus(s: EmailStatus): void {
    this.emit('email_status', { type: 'email_status', ...s } satisfies EmailStatusMsg);
    // The queue count changed once a mail left `sending`: sent and failed leave the queue, retrying goes back into it.
    if (s.status !== 'sending') this.emitSnapshot();
  }

  /** Read-only: no snapshot, no store write. */
  private listMachines(): MachinesResult {
    const { profiles = [], listPorts: scan = listPorts } = this.deps;
    return {
      profiles: profiles.map(({ id, name, manufacturer }) => ({ id, name, manufacturer })),
      ports: scan(),
    };
  }

  /** Tells every client about changed settings; says so when the restart they need could not be scheduled. */
  private settingsChanged(r: Result<SettingsChange>, cmd: string): Result<UpdateSettingsResult> {
    if (!r.ok) return r;
    const { restartRequired, flagError } = r.value;
    if (flagError) this.deps.log(`${cmd}: cannot write the restart flag: ${flagError.stack ?? String(flagError)}`);
    this.emitSnapshot(); // the settings are applied either way
    if (flagError) return fail('INTERNAL', `settings saved, but the restart could not be scheduled: ${flagError.message}`);
    return ok({ settings: this.settings.public(), restartRequired });
  }

  private emitEvent(event: RoastEvent, replaced: RoastEvent | null): void {
    this.emit('event', { type: 'event', event, replaced } satisfies EventMsg);
  }

  /**
   * Writes a dropped batch's files in the background. A failure is logged and never reaches the command that
   * triggered it: the Drop stands. Reads the batch when its turn comes, so the newest data is written.
   */
  private exportBatch(id: string, what: 'all' | 'json' | 'data'): void {
    const { store, config, log } = this.deps;
    this.exportChain = this.exportChain.then(async () => {
      try {
        const b = store.getBatch(id);
        if (!b || b.meta.status !== 'dropped') return; // an aborted batch is not exported
        if (what === 'json') {
          await writeBatchJson(config.paths.logsDir, b);
          return;
        }
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (what === 'data') {
          await writeBatchFile(config.paths.logsDir, `${id}.csv`, batchCsv(b, timeZone));
          await writeBatchJson(config.paths.logsDir, b);
        } else {
          await writeBatchFiles(config.paths.logsDir, b, { timeZone, title: batchTitle(b, timeZone) });
        }
      } catch (e) {
        log(`export ${id} failed: ${(e as Error).message}`);
      }
    }).catch(() => {}); // a log that throws must not end the chain: every later export and stop() wait on it
  }

  /** A full snapshot for every connected client, after a command changed what a screen shows. */
  private emitSnapshot(): void {
    this.emit('snapshot', { type: 'snapshot', snapshot: this.snapshot() } satisfies SnapshotMsg);
  }

  private emitState(): void {
    this.emit('state', { type: 'state', ...this.recorder.current() } satisfies StateMsg);
  }

  snapshot(): Snapshot {
    const { store, config } = this.deps;
    const now = this.time.now();
    const plan = this.recorder.plan(now);
    const next = nextOfPlan(plan);
    const view = this.recorder.current();
    const trace = this.recorder.trace();
    const overlayId = store.getSetting<string | null>('overlayBatchId') ?? null;
    const overlayBatch = overlayId ? store.getBatch(overlayId) : null;
    return {
      state: view.state,
      phase: view.phase,
      device: { ...this.device },
      batch: view.batch,
      samples: trace.samples,
      events: trace.events,
      preview: trace.preview,
      overlay: overlayBatch ? { batchId: overlayBatch.meta.id, samples: overlayBatch.samples } : null,
      defaults: this.recorder.nextCoffee(now),
      clockSynced: this.clockSyncedFlag,
      locale: config.locale,
      setupComplete: !!config.roastery,
      summary: view.summary,
      email: this.mail.status(),
      // Field by field: a channel also holds its slave id and registers, which clients have no use for.
      channels: this.deps.profile.channels.map(({ name, label, chart }) => ({ name, label: label ?? name, chart })),
      firstCrackC: config.batch.firstCrackC ?? null,
      dryEndC: config.batch.dryEndC,
      changeover: this.recorder.changeover(),
      plan: { items: plan.items, nextId: next?.id ?? null },
      day: this.recorder.day(now),
      recentCoffees: this.recentCoffees(),
      warnings: [...(this.deps.warnings ?? [])],
    };
  }

  /** The named coffees of the latest batches, each once, with the weight it had last. */
  private recentCoffees(): Coffee[] {
    const seen = new Map<string, Coffee>();
    for (const { lot, species = null, weightKg } of this.deps.store.listBatches(60)) {
      const key = `${lot.trim().toLocaleLowerCase()}|${species}`;
      if (!isPlaceholderLot(lot) && !seen.has(key)) seen.set(key, { lot, species, weightKg });
      if (seen.size === RECENT_COFFEES) break;
    }
    return [...seen.values()];
  }
}
