import type { Locale } from '@roast/i18n';
import type { EmailStatus } from '@roast/protocol';
import type { OutboxRow, Store } from '../store.js';
import { redact, type MailMessage } from './compose.js';

/** Wait before retry n (0-based); after the last one every retry waits the last delay again. */
export const RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 1_800_000, 3_600_000];
/** A mail still failing this long after it was queued is dropped. */
export const GIVE_UP_AFTER_MS = 86_400_000;
export const MAX_EMAILS_PER_HOUR = 30;

const HOUR_MS = 3_600_000;

/** More than `MAX_EMAILS_PER_HOUR` mails were queued within the last hour. */
export class RateLimitError extends Error {
  constructor() {
    super(`At most ${MAX_EMAILS_PER_HOUR} emails can be queued per hour`);
    this.name = 'RateLimitError';
  }
}

/**
 * True when retrying cannot help: bad credentials, a refused address or a permanent (5xx) SMTP reply.
 * A 4xx reply always retries, whatever the code: Gmail answers `454 Too many login attempts` as EAUTH.
 */
export function isPermanent(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const { code, responseCode } = err as { code?: unknown; responseCode?: unknown };
  if (typeof responseCode === 'number' && responseCode >= 400 && responseCode <= 499) return false;
  if (code === 'EAUTH' || code === 'EENVELOPE') return true;
  return typeof responseCode === 'number' && responseCode >= 500 && responseCode <= 599;
}

/** What a screen calls the mail: the batch, or the first and last of a day (`PS-20261230-01…08`). */
const rowName = ({ batchId, dayBatches }: OutboxRow): string =>
  dayBatches && dayBatches.length > 1 ? `${dayBatches[0]}…${dayBatches.at(-1)!.split('-').at(-1)}` : batchId;

export interface OutboxDeps {
  store: Store;
  send: (m: MailMessage) => Promise<void>;
  /** Builds the message for a queued row; a throw (for example, the batch is gone) fails the mail for good. */
  build: (row: OutboxRow) => Promise<MailMessage>;
  now: () => number;
  /** The SMTP password, so that no error text carries it. */
  secret: () => string | undefined;
  onStatus: (s: EmailStatus) => void;
  /** False while a send must wait (a batch is roasting: rendering a chart would stall the sampler). Default: always. */
  canSend?: () => boolean;
  /** Receives redacted text only. */
  log: (msg: string) => void;
}

/** The persistent mail queue: rows live in SQLite, so a mail waits through a lost network and a restart. */
export class Outbox {
  private running = false;
  /** A tick was asked for while one ran: the running one looks at the queue again before it ends. */
  private rerun = false;

  constructor(private readonly deps: OutboxDeps) {}

  /** Queues a mail for a batch. The caller ticks afterwards. */
  enqueue(batchId: string, to: string, locale?: Locale, dayBatches?: string[]): number {
    const { store, now } = this.deps;
    const at = now();
    if (store.countEmailsSince(at - HOUR_MS) >= MAX_EMAILS_PER_HOUR) throw new RateLimitError();
    return store.enqueueEmail(batchId, to, at, locale ?? null, dayBatches ?? null);
  }

  /**
   * At startup: a mail left `sending` by a stopped daemon goes back in the queue. Delivery is at least once: if the
   * daemon stopped after the server accepted the message but before the row was marked `sent`, the mail is sent again.
   */
  recover(): void {
    this.deps.store.resetSendingEmails();
  }

  /**
   * Sends every due mail, one at a time. A call during a running tick returns at once, and makes the running tick
   * read the queue again before it ends, so a mail queued meanwhile does not wait for the next timer. Never rejects.
   */
  async tick(): Promise<void> {
    if (this.deps.canSend && !this.deps.canSend()) return; // the rows stay queued; the next tick after the batch sends them
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.rerun = false;
        for (const row of this.deps.store.dueEmails(this.deps.now())) {
          if (this.deps.canSend && !this.deps.canSend()) break; // a batch started while earlier rows were sending
          try {
            await this.attempt(row);
          } catch (err) {
            // The database failed after the row was marked `sending`: put it back in the queue, so the next tick finds it.
            this.deps.log(`outbox ${row.id}: ${this.clean(err)}`);
            try {
              this.deps.store.updateEmail(row.id, { status: 'queued' });
            } catch (again) {
              this.deps.log(`outbox ${row.id}: cannot requeue: ${this.clean(again)}`);
            }
          }
        }
      } while (this.rerun);
    } catch (err) {
      this.deps.log(`outbox: ${this.clean(err)}`);
    } finally {
      this.running = false;
    }
  }

  private async attempt(row: OutboxRow): Promise<void> {
    const { store, send, build, now } = this.deps;
    store.updateEmail(row.id, { status: 'sending' });
    this.push(row, { status: 'sending' });
    let failed = false;
    let failure: unknown;
    let permanent = false;
    try {
      const message = await build(row);
      try {
        await send(message);
      } catch (err) {
        failed = true;
        failure = err;
        permanent = isPermanent(err);
      }
    } catch (err) {
      failed = true;
      failure = err;
      permanent = true;
    }
    const at = now();
    const attempts = row.attempts + 1;
    if (!failed) {
      store.updateEmail(row.id, { status: 'sent', attempts, sentAt: at, lastError: null });
      this.push(row, { status: 'sent' });
      return;
    }
    const error = this.clean(failure);
    if (permanent || at - row.createdAt >= GIVE_UP_AFTER_MS) {
      store.updateEmail(row.id, { status: 'failed', attempts, lastError: error });
      this.deps.log(`mail ${row.id} for batch ${row.batchId} failed: ${error}`);
      this.push(row, { status: 'failed', error });
      return;
    }
    const nextAt = at + RETRY_DELAYS_MS[Math.min(row.attempts, RETRY_DELAYS_MS.length - 1)]!;
    store.updateEmail(row.id, { status: 'queued', attempts, nextAt, lastError: error });
    this.deps.log(`mail ${row.id} for batch ${row.batchId} will retry: ${error}`);
    this.push(row, { status: 'retrying', error, nextAt });
  }

  /** The error text, with the SMTP password removed. Everything that stores, logs or pushes an error goes through here. */
  private clean(err: unknown): string {
    const text = err instanceof Error ? err.message : String(err);
    return redact(text, this.deps.secret()).slice(0, 500);
  }

  /** A listener that throws must not stop the queue. */
  private push(row: OutboxRow, rest: Pick<EmailStatus, 'status' | 'error' | 'nextAt'>): void {
    try {
      this.deps.onStatus({ outboxId: row.id, batchId: rowName(row), to: row.to, ...rest });
    } catch (err) {
      this.deps.log(`outbox ${row.id}: status listener failed: ${this.clean(err)}`);
    }
  }
}
