import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { summarize, type ErrorCode, type FailureReason, type Result } from '@roast/core';
import { batchCsv, batchPng, renderPng, writeBatchFile } from '@roast/export';
import { isLocale, type Locale } from '@roast/i18n';
import { isEmailAddress, type EmailStatus, type Snapshot } from '@roast/protocol';
import type { Clock } from '../clock.js';
import type { Config } from '../config.js';
import type { OutboxRow, Store } from '../store.js';
import { mailChartSvg } from './chart.js';
import { composeDay } from './composeDay.js';
import { composeReport, composeTest, redact, type MailMessage } from './compose.js';
import { loadLogo } from './logo.js';
import { Outbox, RateLimitError } from './outbox.js';
import { smtpTransport } from './transport.js';

const TEST_EMAIL_TIMEOUT_MS = 45_000;
/** Settings key: dropped batches whose report has still to go to the manager. */
const MANAGER_PENDING = 'managerPending';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (code: ErrorCode, message: string, reason?: FailureReason): Result<never> => ({ ok: false, code, message, ...(reason && { reason }) });
const notSetUp = () => fail('INVALID_STATE', 'email is not set up', 'email_not_set_up');

export interface ReportMailDeps {
  store: Store;
  /** The settings in force, read afresh each time, so a change applies without a restart. */
  settings: () => Config;
  /** The folder a logo path is relative to, or null without a config file. */
  configDir: string | null;
  clock: Clock;
  /** False while a send must wait: a batch is roasting, and rendering a chart would stall the sampler. */
  canSend: () => boolean;
  /** Resolves when the files of the batches dropped so far have been written. */
  exportsDone: () => Promise<void>;
  /** Replaces the SMTP transport. */
  send?: (m: MailMessage) => Promise<void>;
  onStatus: (s: EmailStatus) => void;
  /** The number of mails waiting, or the last recipient, changed. */
  onQueueChange: () => void;
  log: (msg: string) => void;
}

/**
 * The report mail: when a roast report goes out, to whom, and what is in it. The daemon says what happened to a batch
 * (charged, dropped, weighed) and passes on a person's send and test.
 */
export class ReportMail {
  private readonly outbox: Outbox;
  /** The password the latest send used, so its errors are redacted with it even after a settings change. */
  private sendSecret: string | undefined;
  private testBusy = false;

  constructor(private readonly deps: ReportMailDeps) {
    this.outbox = new Outbox({
      store: deps.store,
      send: (m) => this.send(m),
      build: (row) => this.build(row),
      now: () => deps.clock.now(),
      secret: () => this.sendSecret ?? deps.settings().smtp?.password,
      onStatus: deps.onStatus,
      canSend: deps.canSend,
      log: deps.log,
    });
  }

  /** What a screen needs to offer email. */
  status(): Snapshot['email'] {
    const { store, settings } = this.deps;
    return {
      ready: this.ready(),
      defaultTo: store.getSetting<string>('lastEmailTo') ?? settings().smtp?.defaultTo ?? null,
      queued: store.countQueuedEmails(),
    };
  }

  /** At start: a mail left half sent goes back in the queue. */
  recover(): void {
    this.outbox.recover();
  }

  /** Sends every due mail. Never rejects. */
  tick(): Promise<void> {
    return this.outbox.tick();
  }

  /** A batch was charged: the reports of batches nobody weighed leave now; the queue holds them until this roast ends. */
  charged(): void {
    this.queueForManager();
  }

  /** At Drop: only a batch noted here is ever mailed by itself, so older batches are never swept up. */
  dropped(batchId: string): void {
    const { store, log } = this.deps;
    try {
      if (!this.managerAddress()) return;
      store.setSetting(MANAGER_PENDING, [...(store.getSetting<string[]>(MANAGER_PENDING) ?? []), batchId]);
    } catch (err) {
      log(`manager mail for ${batchId} not noted: ${(err as Error).message}`);
    }
  }

  /** The batch goes on roasting after all: its report waits for the real Drop. Runs inside the transaction that says so. */
  undropped(batchId: string): void {
    const { store } = this.deps;
    store.cancelQueuedEmails(batchId);
    store.setSetting(MANAGER_PENDING, (store.getSetting<string[]>(MANAGER_PENDING) ?? []).filter((id) => id !== batchId));
  }

  /** The roasted weight was saved: the report is complete. */
  weighed(batchId: string): void {
    this.queueForManager(batchId);
  }

  /** Queues one mail about the batches of a day. It is written when it leaves, so a weight saved meanwhile is in it. */
  queueDay(batchIds: string[], to: string, locale?: Locale): Result<{ outboxId: number }> {
    if (!this.ready()) return notSetUp();
    const found = batchIds.map((id) => this.deps.store.getBatchMeta(id));
    if (found.some((b) => b === null)) return fail('NOT_FOUND', 'a batch of the day is gone');
    if (!found.some((b) => b?.status === 'dropped')) return fail('INVALID_STATE', 'no batch of the day was dropped');
    return this.enqueue(batchIds.at(-1)!, to, locale, batchIds);
  }

  /** Queues a person's own send of a dropped batch. The send runs in the background; pushes report it. */
  queue(batchId: string, to: string, locale?: Locale): Result<{ outboxId: number }> {
    const { store } = this.deps;
    if (!this.ready()) return notSetUp();
    const b = store.getBatch(batchId);
    if (!b) return fail('NOT_FOUND', `no batch ${batchId}`);
    if (b.meta.status !== 'dropped') return fail('INVALID_STATE', `batch ${batchId} is ${b.meta.status}: only a dropped batch is emailed`);
    return this.enqueue(batchId, to, locale);
  }

  private enqueue(batchId: string, to: string, locale?: Locale, dayBatches?: string[]): Result<{ outboxId: number }> {
    const { store } = this.deps;
    let outboxId: number;
    try {
      outboxId = this.outbox.enqueue(batchId, to, locale, dayBatches);
    } catch (err) {
      if (err instanceof RateLimitError) return fail('BAD_REQUEST', 'too many emails in the last hour', 'email_rate_limit');
      throw err;
    }
    store.setSetting('lastEmailTo', to);
    this.deps.onQueueChange(); // the other clients see it at once, before the tick takes the row
    void this.outbox.tick(); // never rejects; a tick already running looks at the queue again
    return ok({ outboxId });
  }

  /**
   * Sends one test mail now, outside the queue, and never more than one at a time. Gives up after 45 s, and the SMTP
   * session is aborted then too. Only the redacted message leaves here.
   */
  async test(to: string, locale?: Locale): Promise<Result<null>> {
    if (!this.ready()) return notSetUp();
    if (this.testBusy) return fail('BAD_REQUEST', 'a test email is already being sent');
    this.testBusy = true;
    const { clock, log } = this.deps;
    const live = this.deps.settings();
    const password = live.smtp?.password; // the one this send uses, whatever the settings say when it fails
    let timer: unknown;
    try {
      const message = composeTest({ roastery: live.roastery, locale: locale ?? live.locale, from: live.smtp!.from, to });
      const send = this.deps.send ?? smtpTransport(live.smtp!, TEST_EMAIL_TIMEOUT_MS);
      const timeout = new Promise<never>((_, reject) => {
        timer = clock.setTimeout(() => reject(new Error(`the mail server did not answer within ${TEST_EMAIL_TIMEOUT_MS / 1000} seconds`)), TEST_EMAIL_TIMEOUT_MS);
      });
      await Promise.race([send(message), timeout]);
      return ok(null);
    } catch (err) {
      const text = redact(err instanceof Error ? err.message : String(err), password).slice(0, 500);
      log(`test email to ${to} failed: ${text}`);
      return fail('INTERNAL', text);
    } finally {
      if (timer !== undefined) clock.clearTimeout(timer);
      this.testBusy = false;
    }
  }

  /** Smtp settings, a password and a bare sender address are all saved (a file from before the address check may hold a display name). */
  private ready(): boolean {
    const { smtp } = this.deps.settings();
    return !!smtp && !!smtp.password && isEmailAddress(smtp.from);
  }

  /** Where every roast report goes by itself, or null when the setting is empty or unusable. */
  private managerAddress(): string | null {
    const to = this.deps.settings().smtp?.managerTo?.trim();
    return to && isEmailAddress(to) ? to : null;
  }

  /**
   * Queues the waiting reports for the manager: one batch, or all of them. Each leaves the waiting list in the same
   * transaction that queues it, so it is sent once. Never throws: the command that led here stands. What cannot be
   * queued now (e-mail not ready, hourly limit) stays waiting for the next call. The remembered recipient of the manual
   * box is left alone.
   */
  private queueForManager(only?: string): void {
    const { store, log } = this.deps;
    let queued = 0;
    try {
      const waiting = () => store.getSetting<string[]>(MANAGER_PENDING) ?? [];
      const due = waiting().filter((id) => only === undefined || id === only);
      if (due.length === 0) return;
      const to = this.managerAddress();
      if (!to) return store.setSetting(MANAGER_PENDING, waiting().filter((id) => !due.includes(id)));
      if (!this.ready()) return;
      for (const id of due) {
        store.transaction(() => {
          this.outbox.enqueue(id, to);
          store.setSetting(MANAGER_PENDING, waiting().filter((x) => x !== id));
        });
        queued++;
      }
    } catch (err) {
      log(`manager mail not queued: ${(err as Error).message}`);
    }
    if (queued === 0) return;
    try {
      this.deps.onQueueChange();
    } catch (err) {
      log(`snapshot after manager mail failed: ${(err as Error).message}`);
    }
    void this.outbox.tick(); // never rejects
  }

  /** One queued send, over the smtp settings of this moment. */
  private send(m: MailMessage): Promise<void> {
    const { smtp } = this.deps.settings();
    if (!smtp) return Promise.reject(new Error('email is not set up'));
    this.sendSecret = smtp.password;
    return (this.deps.send ?? smtpTransport(smtp))(m);
  }

  private buildDay(row: OutboxRow, ids: string[]): MailMessage {
    const { store, configDir } = this.deps;
    const live = this.deps.settings();
    if (!live.smtp) throw new Error('email is not set up');
    return composeDay({
      batches: ids.flatMap((id) => store.getBatchMeta(id) ?? []),
      roastery: live.roastery,
      locale: isLocale(row.locale) ? row.locale : live.locale,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      from: live.smtp.from,
      to: row.to,
      logo: configDir !== null ? loadLogo(live.roastery?.logo, configDir) : null,
    });
  }

  /** The report for a queued row. The files in logsDir when they are there; otherwise rebuilt in memory from the database. */
  private async build(row: OutboxRow): Promise<MailMessage> {
    const { store, configDir, log } = this.deps;
    await this.deps.exportsDone(); // the Drop's own files first, so a fresh drop is not rendered twice
    const live = this.deps.settings();
    if (row.dayBatches) return this.buildDay(row, row.dayBatches);
    const b = store.getBatch(row.batchId);
    if (!b) throw new Error(`no batch ${row.batchId}`);
    if (!live.smtp) throw new Error('email is not set up');
    // The language the mail was asked for in; a queued row may name none, or one this version no longer has.
    const locale = isLocale(row.locale) ? row.locale : live.locale;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const [csvFile, pngFile] = await Promise.all([this.exportedFile(`${b.meta.id}.csv`), this.exportedFile(`${b.meta.id}.png`)]);
    const png = pngFile ?? batchPng(b, timeZone);
    const csv = csvFile ? csvFile.toString('utf8') : batchCsv(b, timeZone);
    // What had to be rebuilt goes back to logsDir, so a retry or a later send renders nothing. A failure is only logged.
    const rebuilt: Array<[string, string | Buffer]> = [];
    if (!pngFile) rebuilt.push([`${b.meta.id}.png`, png]);
    if (!csvFile) rebuilt.push([`${b.meta.id}.csv`, csv]);
    for (const [name, data] of rebuilt) {
      try {
        await writeBatchFile(live.paths.logsDir, name, data);
      } catch (e) {
        log(`write-back of ${name} failed: ${(e as Error).message}`);
      }
    }
    // Only the manager's copy says who roasted and compares with the batch before: a hand-sent mail may go to a customer.
    const internal = this.managerAddress()?.toLowerCase() === row.to.trim().toLowerCase();
    let chart: Buffer | null = null;
    try {
      const svg = mailChartSvg(b, locale);
      if (svg) chart = renderPng(svg);
    } catch (e) {
      log(`mail chart for ${b.meta.id} failed: ${(e as Error).message}`);
    }
    return composeReport({
      b,
      chart,
      internal,
      previous: internal ? store.previousDropped(b.meta.lot, b.meta.chargeAt) : null,
      summary: b.summary ?? summarize(b.meta, b.events),
      roastery: live.roastery,
      locale,
      timeZone,
      from: live.smtp.from,
      to: row.to,
      png,
      csv,
      logo: configDir !== null ? loadLogo(live.roastery?.logo, configDir) : null,
    });
  }

  /** A file written at Drop, or null when it is missing or empty. */
  private async exportedFile(name: string): Promise<Buffer | null> {
    try {
      const data = await readFile(join(this.deps.settings().paths.logsDir, name));
      return data.length > 0 ? data : null;
    } catch {
      return null;
    }
  }
}
