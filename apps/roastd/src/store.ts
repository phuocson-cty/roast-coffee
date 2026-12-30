import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import type { BatchMeta, BatchStatus, BatchSummary, MarkType, RoastEvent, Sample, Species } from '@roast/core';
import type { Locale } from '@roast/i18n';

/** The schema text of each version, kept as written: a migration runs the versions a database has not seen. */
export const SCHEMA_V1 = `
CREATE TABLE batches (
  id TEXT PRIMARY KEY,
  lot TEXT NOT NULL,
  weight_kg REAL NOT NULL,
  roasted_kg REAL,
  operator TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  charge_at INTEGER NOT NULL,
  ended_at INTEGER,
  status TEXT NOT NULL,
  summary TEXT
);
CREATE INDEX batches_charge_at ON batches (charge_at);
CREATE TABLE samples (
  batch_id TEXT NOT NULL REFERENCES batches (id),
  t REAL NOT NULL,
  bt REAL,
  et REAL,
  ror REAL,
  extra TEXT
);
CREATE INDEX samples_batch_t ON samples (batch_id, t);
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches (id),
  type TEXT NOT NULL,
  t REAL NOT NULL,
  bt REAL,
  et REAL,
  source TEXT NOT NULL,
  payload TEXT
);
CREATE INDEX events_batch ON events (batch_id);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export const SCHEMA_V2 = `
CREATE TABLE outbox (
  id INTEGER PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches (id),
  to_addr TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX outbox_due ON outbox (status, next_at);
`;

export const SCHEMA_V3 = `
ALTER TABLE batches ADD COLUMN species TEXT;
CREATE TABLE batch_edits (
  id INTEGER PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches (id),
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  edited_by TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX batch_edits_batch ON batch_edits (batch_id);
`;

/** The language a queued mail was asked for in; null: the roastery's, when it is sent. An older roastd ignores the column. */
export const SCHEMA_V4 = `
ALTER TABLE outbox ADD COLUMN locale TEXT;
`;

/** The batches (JSON) of a day report; null: the mail is about `batch_id` alone. */
export const SCHEMA_V5 = `
ALTER TABLE outbox ADD COLUMN day_batches TEXT;
`;

const SCHEMA_VERSION = 5;

export type OutboxStatus = 'queued' | 'sending' | 'sent' | 'failed';

/** One queued email. `nextAt` is when the worker may try it next. */
export interface OutboxRow {
  id: number;
  batchId: string;
  to: string;
  status: OutboxStatus;
  attempts: number;
  nextAt: number;
  lastError: string | null;
  createdAt: number;
  sentAt: number | null;
  locale: string | null;
  /** The batches of a day report; null: a mail about one batch. */
  dayBatches: string[] | null;
}

interface OutboxDbRow {
  id: number;
  batch_id: string;
  to_addr: string;
  status: OutboxStatus;
  attempts: number;
  next_at: number;
  last_error: string | null;
  created_at: number;
  sent_at: number | null;
  locale: string | null;
  day_batches: string | null;
}

const toOutbox = (r: OutboxDbRow): OutboxRow => ({
  id: r.id,
  batchId: r.batch_id,
  to: r.to_addr,
  status: r.status,
  attempts: r.attempts,
  nextAt: r.next_at,
  lastError: r.last_error,
  createdAt: r.created_at,
  sentAt: r.sent_at,
  locale: r.locale,
  dayBatches: r.day_batches === null ? null : (JSON.parse(r.day_batches) as string[]),
});

interface BatchRow {
  id: string;
  lot: string;
  weight_kg: number;
  roasted_kg: number | null;
  operator: string;
  profile_id: string;
  charge_at: number;
  ended_at: number | null;
  status: BatchStatus;
  summary: string | null;
  species: Species | null;
}
interface SampleRow {
  t: number;
  bt: number | null;
  et: number | null;
  ror: number | null;
  extra: string | null;
}
interface EventRow {
  type: RoastEvent['type'];
  t: number;
  bt: number | null;
  et: number | null;
  source: string;
  payload: string | null;
}

const toMeta = (r: BatchRow): BatchMeta => ({
  id: r.id,
  lot: r.lot,
  weightKg: r.weight_kg,
  roastedKg: r.roasted_kg,
  operator: r.operator,
  profileId: r.profile_id,
  chargeAt: r.charge_at,
  endedAt: r.ended_at,
  status: r.status,
  ...(r.species != null && { species: r.species }), // != : a database read before its migration has no such column
});
const toSample = (r: SampleRow): Sample => {
  const s: Sample = { t: r.t, bt: r.bt, et: r.et, ror: r.ror };
  if (r.extra) s.extra = JSON.parse(r.extra) as Record<string, number | null>;
  return s;
};
const toEvent = (r: EventRow): RoastEvent => {
  const e: RoastEvent = { type: r.type, t: r.t, bt: r.bt, et: r.et, source: r.source };
  if (r.payload) e.payload = JSON.parse(r.payload) as RoastEvent['payload'];
  return e;
};
const parseSummary = (s: string | null) => (s ? (JSON.parse(s) as BatchSummary) : null);

/** SQLite (WAL) persistence for batches, samples, events and settings. */
export class Store {
  private constructor(private readonly db: Database.Database) {}

  static open(file: string): Store {
    mkdirSync(dirname(file), { recursive: true });
    const db = new Database(file);
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    db.pragma('foreign_keys = ON');
    const version = db.pragma('user_version', { simple: true }) as number;
    if (version < SCHEMA_VERSION) {
      // One transaction: a power cut leaves the old schema or the new one, never half of it.
      db.transaction(() => {
        if (version < 1) db.exec(SCHEMA_V1);
        if (version < 2) db.exec(SCHEMA_V2);
        if (version < 3) db.exec(SCHEMA_V3);
        if (version < 4) db.exec(SCHEMA_V4);
        if (version < 5) db.exec(SCHEMA_V5);
        db.pragma(`user_version = ${SCHEMA_VERSION}`);
      })();
    }
    return new Store(db);
  }

  /**
   * Opens an existing database for reading only: it creates no folder, no file and no schema, and works while the
   * daemon has the database open (WAL). Throws when the file is missing or is not a roastd database.
   */
  static openReadonly(file: string): Store {
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try {
      if ((db.pragma('user_version', { simple: true }) as number) < 1) throw new Error(`${file} is not a roastd database`);
    } catch (e) {
      db.close();
      throw e;
    }
    return new Store(db);
  }

  /** Runs `fn` in one SQLite transaction: commits when it returns, rolls everything back when it throws. */
  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  createBatch(m: BatchMeta): void {
    this.db
      .prepare(
        `INSERT INTO batches (id, lot, weight_kg, roasted_kg, operator, profile_id, charge_at, ended_at, status, species)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(m.id, m.lot, m.weightKg, m.roastedKg, m.operator, m.profileId, m.chargeAt, m.endedAt, m.status, m.species ?? null);
  }

  appendSamples(batchId: string, samples: readonly Sample[]): void {
    if (samples.length === 0) return;
    const ins = this.db.prepare('INSERT INTO samples (batch_id, t, bt, et, ror, extra) VALUES (?, ?, ?, ?, ?, ?)');
    this.db.transaction(() => {
      for (const s of samples) ins.run(batchId, s.t, s.bt, s.et, s.ror, s.extra ? JSON.stringify(s.extra) : null);
    })();
  }

  insertEvent(batchId: string, e: RoastEvent): void {
    this.db
      .prepare('INSERT INTO events (batch_id, type, t, bt, et, source, payload) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(batchId, e.type, e.t, e.bt, e.et, e.source, e.payload ? JSON.stringify(e.payload) : null);
  }

  /** Deletes events of e.type for the batch, then inserts e (TP / DRY_END corrections). */
  replaceEvent(batchId: string, e: RoastEvent): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM events WHERE batch_id = ? AND type = ?').run(batchId, e.type);
      this.insertEvent(batchId, e);
    })();
  }

  deleteEvent(batchId: string, type: RoastEvent['type']): void {
    this.db.prepare('DELETE FROM events WHERE batch_id = ? AND type = ?').run(batchId, type);
  }

  updateBatch(
    id: string,
    patch: Partial<Pick<BatchMeta, 'status' | 'endedAt' | 'roastedKg' | 'lot' | 'weightKg' | 'chargeAt'>> & {
      /** null clears it. */
      species?: Species | null;
      /** null clears it. */
      summary?: BatchSummary | null;
    },
  ): void {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (patch.status !== undefined) (sets.push('status = ?'), vals.push(patch.status));
    if (patch.endedAt !== undefined) (sets.push('ended_at = ?'), vals.push(patch.endedAt));
    if (patch.roastedKg !== undefined) (sets.push('roasted_kg = ?'), vals.push(patch.roastedKg));
    if (patch.lot !== undefined) (sets.push('lot = ?'), vals.push(patch.lot));
    if (patch.weightKg !== undefined) (sets.push('weight_kg = ?'), vals.push(patch.weightKg));
    if (patch.species !== undefined) (sets.push('species = ?'), vals.push(patch.species));
    if (patch.summary !== undefined) (sets.push('summary = ?'), vals.push(patch.summary && JSON.stringify(patch.summary)));
    if (patch.chargeAt !== undefined) (sets.push('charge_at = ?'), vals.push(patch.chargeAt));
    if (sets.length === 0) return;
    this.db.prepare(`UPDATE batches SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  }

  /** Notes one change to a batch's name, green weight or a mark (its seconds since Charge): what it was, what it became, who and when. */
  insertEdit(e: { batchId: string; field: 'lot' | 'species' | 'weightKg' | MarkType | 'CHARGE' | 'DROP'; oldValue: string | null; newValue: string | null; editedBy: string; at: number }): void {
    this.db
      .prepare('INSERT INTO batch_edits (batch_id, field, old_value, new_value, edited_by, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(e.batchId, e.field, e.oldValue, e.newValue, e.editedBy, e.at);
  }

  /** Takes the samples later than `t` away from a batch. */
  deleteSamplesAfter(batchId: string, t: number): void {
    this.db.prepare('DELETE FROM samples WHERE batch_id = ? AND t > ?').run(batchId, t);
  }

  /** Writes a batch's whole curve and events anew. */
  replaceCurve(batchId: string, samples: readonly Sample[], events: readonly RoastEvent[]): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM samples WHERE batch_id = ?').run(batchId);
      this.db.prepare('DELETE FROM events WHERE batch_id = ?').run(batchId);
      this.appendSamples(batchId, samples);
      for (const e of events) this.insertEvent(batchId, e);
    });
  }

  /** Removes a batch that never was: roastd started it by itself and was wrong. */
  deleteBatch(batchId: string): void {
    this.transaction(() => {
      for (const table of ['samples', 'events', 'batch_edits', 'outbox']) this.db.prepare(`DELETE FROM ${table} WHERE batch_id = ?`).run(batchId);
      this.db.prepare('DELETE FROM batches WHERE id = ?').run(batchId);
    });
  }

  /** Takes a batch's mails that have not gone yet out of the queue. */
  cancelQueuedEmails(batchId: string): void {
    this.db.prepare("DELETE FROM outbox WHERE batch_id = ? AND status = 'queued'").run(batchId);
  }

  /** The history of a batch's edits, oldest first. */
  listEdits(batchId: string): Array<{ field: string; oldValue: string | null; newValue: string | null; editedBy: string; at: number }> {
    return (
      this.db
        .prepare('SELECT field, old_value, new_value, edited_by, at FROM batch_edits WHERE batch_id = ? ORDER BY id')
        .all(batchId) as Array<{ field: string; old_value: string | null; new_value: string | null; edited_by: string; at: number }>
    ).map((r) => ({ field: r.field, oldValue: r.old_value, newValue: r.new_value, editedBy: r.edited_by, at: r.at }));
  }

  getOpenBatch(): BatchMeta | null {
    const r = this.db
      .prepare("SELECT * FROM batches WHERE status = 'roasting' ORDER BY charge_at DESC LIMIT 1")
      .get() as BatchRow | undefined;
    return r ? toMeta(r) : null;
  }

  getBatch(
    id: string,
  ): { meta: BatchMeta; samples: Sample[]; events: RoastEvent[]; summary: BatchSummary | null } | null {
    const r = this.db.prepare('SELECT * FROM batches WHERE id = ?').get(id) as BatchRow | undefined;
    if (!r) return null;
    const samples = (
      this.db.prepare('SELECT t, bt, et, ror, extra FROM samples WHERE batch_id = ? ORDER BY t').all(id) as SampleRow[]
    ).map(toSample);
    const events = (
      this.db
        .prepare('SELECT type, t, bt, et, source, payload FROM events WHERE batch_id = ? ORDER BY id')
        .all(id) as EventRow[]
    ).map(toEvent);
    return { meta: toMeta(r), samples, events, summary: parseSummary(r.summary) };
  }

  listBatches(limit: number): Array<BatchMeta & { summary: BatchSummary | null }> {
    const rows = this.db.prepare('SELECT * FROM batches ORDER BY charge_at DESC LIMIT ?').all(limit) as BatchRow[];
    return rows.map((r) => ({ ...toMeta(r), summary: parseSummary(r.summary) }));
  }

  /** One batch without its curve and marks. */
  getBatchMeta(id: string): (BatchMeta & { summary: BatchSummary | null }) | null {
    const r = this.db.prepare('SELECT * FROM batches WHERE id = ?').get(id) as BatchRow | undefined;
    return r ? { ...toMeta(r), summary: parseSummary(r.summary) } : null;
  }

  /** The summary of the newest dropped batch of this lot that was charged before `chargeAt`. */
  previousDropped(lot: string, chargeAt: number): BatchSummary | null {
    const r = this.db
      .prepare("SELECT summary FROM batches WHERE lot = ? AND status = 'dropped' AND charge_at < ? ORDER BY charge_at DESC LIMIT 1")
      .get(lot, chargeAt) as { summary: string | null } | undefined;
    return r ? parseSummary(r.summary) : null;
  }

  countBatches(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM batches').get() as { n: number }).n;
  }

  /** Next per-day counter for `${prefix}-${ymd}-NN`. */
  nextSeq(prefix: string, ymd: string): number {
    const head = `${prefix}-${ymd}-`;
    const rows = this.db
      .prepare('SELECT id FROM batches WHERE substr(id, 1, ?) = ?')
      .all(head.length, head) as Array<{ id: string }>;
    const max = rows.reduce((m, r) => Math.max(m, Number.parseInt(r.id.slice(head.length), 10) || 0), 0);
    return max + 1;
  }

  getSetting<T>(key: string): T | undefined {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return r ? (JSON.parse(r.value) as T) : undefined;
  }

  setSetting(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }

  /** Queues a mail for `to`, due at once. Returns the outbox row id. */
  enqueueEmail(batchId: string, to: string, now: number, locale: Locale | null = null, dayBatches: string[] | null = null): number {
    const r = this.db
      .prepare("INSERT INTO outbox (batch_id, to_addr, status, next_at, created_at, locale, day_batches) VALUES (?, ?, 'queued', ?, ?, ?, ?)")
      .run(batchId, to, now, now, locale, dayBatches && JSON.stringify(dayBatches));
    return Number(r.lastInsertRowid);
  }

  /** Queued mails whose `nextAt` has come, oldest first. */
  dueEmails(now: number): OutboxRow[] {
    return (
      this.db
        .prepare("SELECT * FROM outbox WHERE status = 'queued' AND next_at <= ? ORDER BY created_at, id")
        .all(now) as OutboxDbRow[]
    ).map(toOutbox);
  }

  updateEmail(
    id: number,
    patch: Partial<{ status: OutboxStatus; attempts: number; nextAt: number; lastError: string | null; sentAt: number }>,
  ): void {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (patch.status !== undefined) (sets.push('status = ?'), vals.push(patch.status));
    if (patch.attempts !== undefined) (sets.push('attempts = ?'), vals.push(patch.attempts));
    if (patch.nextAt !== undefined) (sets.push('next_at = ?'), vals.push(patch.nextAt));
    if (patch.lastError !== undefined) (sets.push('last_error = ?'), vals.push(patch.lastError));
    if (patch.sentAt !== undefined) (sets.push('sent_at = ?'), vals.push(patch.sentAt));
    if (sets.length === 0) return;
    this.db.prepare(`UPDATE outbox SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  }

  /** Every mail created since `ms`, whatever its status (the hourly send limit). */
  countEmailsSince(ms: number): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM outbox WHERE created_at >= ?').get(ms) as { n: number }).n;
  }

  countQueuedEmails(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'queued'").get() as { n: number }).n;
  }

  /** After a restart no send is in flight: a row left `sending` goes back to the queue. */
  resetSendingEmails(): void {
    this.db.prepare("UPDATE outbox SET status = 'queued' WHERE status = 'sending'").run();
  }

  /** Copies the whole database to `file` (online backup: safe while the daemon writes, and from a read-only connection). */
  async backupTo(file: string): Promise<void> {
    await this.db.backup(file);
  }

  close(): void {
    this.db.close();
  }
}
