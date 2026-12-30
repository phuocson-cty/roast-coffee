import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { summarize, type BatchMeta, type RoastEvent } from '@roast/core';
import Database from 'better-sqlite3';
import { SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, Store } from '../src/store.js';

const opened: Store[] = [];
const dbFile = () => join(mkdtempSync(join(tmpdir(), 'roastd-store-')), 'sub', 'roast.db');
const open = (file = dbFile()) => {
  const s = Store.open(file);
  opened.push(s);
  return s;
};
afterEach(() => {
  while (opened.length) opened.pop()!.close();
});

const meta = (id: string, chargeAt = 1000): BatchMeta => ({
  id, lot: 'Cau Dat', weightKg: 15, roastedKg: null, operator: 'Lan', profileId: 'simulator',
  chargeAt, endedAt: null, status: 'roasting',
});
const ev = (type: RoastEvent['type'], t: number, source = 'Lan'): RoastEvent => ({ type, t, bt: 100, et: 130, source });

test('round-trips a batch with samples and events', () => {
  const s = open();
  s.createBatch(meta('PS-20261207-01'));
  s.appendSamples('PS-20261207-01', [
    { t: -1, bt: 200, et: 230, ror: null },
    { t: 0, bt: 199.5, et: 229, ror: null, extra: { fan: 3 } },
    { t: 1, bt: null, et: null, ror: null },
  ]);
  s.insertEvent('PS-20261207-01', ev('CHARGE', 0));
  s.insertEvent('PS-20261207-01', { ...ev('GAS_AIR', 30), payload: { gas: 60, air: 3, text: '60 / 3' } });
  const b = s.getBatch('PS-20261207-01')!;
  expect(b.meta).toEqual(meta('PS-20261207-01'));
  expect(b.samples).toEqual([
    { t: -1, bt: 200, et: 230, ror: null },
    { t: 0, bt: 199.5, et: 229, ror: null, extra: { fan: 3 } },
    { t: 1, bt: null, et: null, ror: null },
  ]);
  expect(b.events).toEqual([ev('CHARGE', 0), { ...ev('GAS_AIR', 30), payload: { gas: 60, air: 3, text: '60 / 3' } }]);
  expect(b.summary).toBeNull();
  expect(s.getBatch('missing')).toBeNull();
});

test('replaceEvent keeps one TP', () => {
  const s = open();
  s.createBatch(meta('A'));
  s.insertEvent('A', ev('TP', 90, 'auto'));
  s.replaceEvent('A', ev('TP', 95, 'Lan'));
  expect(s.getBatch('A')!.events).toEqual([ev('TP', 95, 'Lan')]);
});

test('updateBatch stores status, end time, roasted weight and summary', () => {
  const s = open();
  s.createBatch(meta('A'));
  const events = [ev('CHARGE', 0), ev('DROP', 600)];
  const summary = summarize({ ...meta('A'), roastedKg: 12.9 }, events);
  s.updateBatch('A', { status: 'dropped', endedAt: 601_000, roastedKg: 12.9, summary });
  const b = s.getBatch('A')!;
  expect(b.meta).toMatchObject({ status: 'dropped', endedAt: 601_000, roastedKg: 12.9 });
  expect(b.summary).toEqual(summary);
});

test('getOpenBatch returns only status roasting', () => {
  const s = open();
  expect(s.getOpenBatch()).toBeNull();
  s.createBatch(meta('A'));
  s.updateBatch('A', { status: 'dropped' });
  s.createBatch(meta('B', 2000));
  expect(s.getOpenBatch()!.id).toBe('B');
});

test('nextSeq counts per prefix and day', () => {
  const s = open();
  s.createBatch(meta('PS-20261207-01'));
  s.createBatch(meta('PS-20261207-02'));
  expect(s.nextSeq('PS', '20261207')).toBe(3);
  expect(s.nextSeq('PS', '20261208')).toBe(1);
  expect(s.nextSeq('XY', '20261207')).toBe(1);
});

test('listBatches newest first, with summaries, and countBatches', () => {
  const s = open();
  s.createBatch(meta('A', 1000));
  s.createBatch(meta('B', 3000));
  s.createBatch(meta('C', 2000));
  expect(s.listBatches(2).map((b) => b.id)).toEqual(['B', 'C']);
  expect(s.listBatches(10)[0]!.summary).toBeNull();
  expect(s.countBatches()).toBe(3);
});

test('settings round-trip JSON', () => {
  const s = open();
  expect(s.getSetting('lastWeightKg')).toBeUndefined();
  s.setSetting('lastWeightKg', 12.5);
  s.setSetting('overlay', { batchId: 'A' });
  s.setSetting('lastWeightKg', 14);
  expect(s.getSetting<number>('lastWeightKg')).toBe(14);
  expect(s.getSetting('overlay')).toEqual({ batchId: 'A' });
});

test('reopening runs no duplicate migration and keeps data', () => {
  const file = dbFile();
  const a = Store.open(file);
  a.createBatch(meta('A'));
  a.close();
  const b = open(file);
  expect(b.countBatches()).toBe(1);
});

test('opens with synchronous = FULL for power-cut durability', () => {
  const s = open();
  const db = (s as unknown as { db: { pragma(s: string, o: { simple: true }): unknown } }).db;
  expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
  expect(db.pragma('synchronous', { simple: true })).toBe(2);
});

test('transaction commits on success and rolls back everything on a throw', () => {
  const s = open();
  expect(s.transaction(() => (s.createBatch(meta('A')), 42))).toBe(42);
  expect(s.countBatches()).toBe(1);
  expect(() =>
    s.transaction(() => {
      s.createBatch(meta('B'));
      s.setSetting('k', 1);
      throw new Error('boom');
    }),
  ).toThrow('boom');
  expect(s.countBatches()).toBe(1);
  expect(s.getSetting('k')).toBeUndefined();
});

test('openReadonly reads a database the daemon still has open, and cannot write', () => {
  const file = dbFile();
  const rw = open(file);
  rw.createBatch(meta('PS-20261207-01'));
  const ro = Store.openReadonly(file);
  opened.push(ro);
  expect(ro.getBatch('PS-20261207-01')!.meta).toEqual(meta('PS-20261207-01'));
  rw.createBatch(meta('PS-20261207-02')); // the daemon keeps writing; the reader sees it
  expect(ro.countBatches()).toBe(2);
  expect(() => ro.createBatch(meta('PS-20261207-03'))).toThrow(/readonly/i);
});

test('openReadonly creates neither the folder nor the schema', () => {
  const file = dbFile();
  expect(() => Store.openReadonly(file)).toThrow();
  expect(existsSync(dirname(file))).toBe(false);
  mkdirSync(dirname(file), { recursive: true });
  expect(() => Store.openReadonly(file)).toThrow();
  expect(existsSync(file)).toBe(false);
});

// ---- outbox (schema v2) --------------------------------------------------------------

type RawDb = { pragma(s: string, o?: { simple: true }): unknown; prepare(s: string): { all(): unknown[] } };
const rawDb = (s: Store) => (s as unknown as { db: RawDb }).db;
const tableNames = (s: Store) =>
  (rawDb(s).prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name);

test('a fresh database is created at schema v3', () => {
  const s = open();
  expect(rawDb(s).pragma('user_version', { simple: true })).toBe(5);
  expect(tableNames(s)).toContain('outbox');
  expect(tableNames(s)).toContain('batch_edits');
});

/** A database as an older roastd left it: the schema text of versions 1 to `version`, one batch in it. */
function oldDb(file: string, version: 1 | 2): void {
  mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  db.exec(SCHEMA_V1);
  if (version >= 2) db.exec(SCHEMA_V2);
  db.pragma(`user_version = ${version}`);
  db.prepare(
    'INSERT INTO batches (id, lot, weight_kg, roasted_kg, operator, profile_id, charge_at, ended_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run('OLD-1', 'Cau Dat', 15, null, 'Lan', 'simulator', 1000, null, 'roasting');
  db.prepare("INSERT INTO settings (key, value) VALUES ('lastWeightKg', '12')").run();
  db.close();
}

test('a v1 database migrates to v3 keeping its rows', () => {
  const file = dbFile();
  oldDb(file, 1);
  const b = open(file);
  expect(rawDb(b).pragma('user_version', { simple: true })).toBe(5);
  expect(tableNames(b)).toContain('outbox');
  expect(tableNames(b)).toContain('batch_edits');
  expect(b.countBatches()).toBe(1);
  expect(b.getSetting<number>('lastWeightKg')).toBe(12);
  expect(b.enqueueEmail('OLD-1', 'a@b.co', 5)).toBeGreaterThan(0);
});

test('opens a version 2 database and migrates it to 3 keeping its rows', () => {
  const file = dbFile();
  oldDb(file, 2);
  const b = open(file);
  expect(rawDb(b).pragma('user_version', { simple: true })).toBe(5);
  expect(tableNames(b)).toContain('batch_edits');
  const old = b.getBatch('OLD-1')!;
  expect(old.meta).toMatchObject({ id: 'OLD-1', lot: 'Cau Dat', weightKg: 15, operator: 'Lan', status: 'roasting' });
  expect(old.meta.species ?? null).toBeNull(); // an old batch has no species
  expect(b.getSetting<number>('lastWeightKg')).toBe(12);
  b.createBatch({ ...meta('NEW-1', 2000), species: 'arabica' });
  expect(b.getBatch('NEW-1')!.meta.species).toBe('arabica');
});

test('species survives createBatch and getBatch', () => {
  const s = open();
  s.createBatch({ ...meta('A', 1000), species: 'robusta' });
  s.createBatch({ ...meta('B', 2000), species: null });
  s.createBatch(meta('C', 3000));
  expect(s.getBatch('A')!.meta.species).toBe('robusta');
  expect(s.getBatch('B')!.meta.species ?? null).toBeNull();
  expect(s.getBatch('C')!.meta.species ?? null).toBeNull();
  expect(s.listBatches(10).find((b) => b.id === 'A')!.species).toBe('robusta');
  expect(s.getOpenBatch()!.species ?? null).toBeNull(); // the newest open one, C
});

test('due emails are queued and due', () => {
  const s = open();
  s.createBatch(meta('A'));
  const first = s.enqueueEmail('A', 'a@b.co', 1000);
  const second = s.enqueueEmail('A', 'c@d.co', 2000);
  const third = s.enqueueEmail('A', 'e@f.co', 3000);
  expect(s.dueEmails(1999).map((r) => r.id)).toEqual([first]);
  expect(s.dueEmails(5000).map((r) => r.id)).toEqual([first, second, third]);
  expect(s.dueEmails(5000)[0]).toEqual({
    id: first, batchId: 'A', to: 'a@b.co', status: 'queued', attempts: 0, nextAt: 1000, lastError: null, createdAt: 1000, sentAt: null, locale: null, dayBatches: null,
  });
  s.updateEmail(first, { status: 'sent', sentAt: 1500 });
  s.updateEmail(second, { status: 'failed', lastError: 'EAUTH', attempts: 1 });
  s.updateEmail(third, { attempts: 2, nextAt: 9000, lastError: 'ETIMEDOUT' });
  expect(s.dueEmails(5000)).toEqual([]);
  expect(s.dueEmails(9000).map((r) => [r.id, r.attempts, r.lastError])).toEqual([[third, 2, 'ETIMEDOUT']]);
  expect(s.countQueuedEmails()).toBe(1);
  s.updateEmail(third, {}); // an empty patch changes nothing
  expect(s.countQueuedEmails()).toBe(1);
});

test('sending rows reset to queued', () => {
  const s = open();
  s.createBatch(meta('A'));
  const a = s.enqueueEmail('A', 'a@b.co', 1000);
  const b = s.enqueueEmail('A', 'c@d.co', 1000);
  const c = s.enqueueEmail('A', 'e@f.co', 1000);
  s.updateEmail(a, { status: 'sending' });
  s.updateEmail(b, { status: 'sent', sentAt: 1100 });
  s.updateEmail(c, { status: 'sending' });
  expect(s.dueEmails(2000).map((r) => r.id)).toEqual([]);
  s.resetSendingEmails();
  expect(s.dueEmails(2000).map((r) => r.id)).toEqual([a, c]);
  expect(s.countQueuedEmails()).toBe(2);
});

test('countEmailsSince counts every row created since the time, whatever its status', () => {
  const s = open();
  s.createBatch(meta('A'));
  const old = s.enqueueEmail('A', 'a@b.co', 1000);
  s.enqueueEmail('A', 'c@d.co', 5000);
  const failed = s.enqueueEmail('A', 'e@f.co', 6000);
  s.updateEmail(old, { status: 'sent', sentAt: 1100 });
  s.updateEmail(failed, { status: 'failed' });
  expect(s.countEmailsSince(0)).toBe(3);
  expect(s.countEmailsSince(5000)).toBe(2);
  expect(s.countEmailsSince(6001)).toBe(0);
});

test('an outbox row needs an existing batch', () => {
  const s = open();
  expect(() => s.enqueueEmail('nope', 'a@b.co', 1)).toThrow();
});

test('updateBatch changes lot, species and weight; a null species clears it', () => {
  const s = open();
  s.createBatch({ ...meta('A'), species: 'robusta' });
  s.updateBatch('A', { lot: 'Lam Dong', weightKg: 12.5, species: 'arabica' });
  expect(s.getBatch('A')!.meta).toMatchObject({ lot: 'Lam Dong', weightKg: 12.5, species: 'arabica' });
  s.updateBatch('A', { species: null });
  expect(s.getBatch('A')!.meta.species ?? null).toBeNull();
  expect(s.getBatch('A')!.meta).toMatchObject({ lot: 'Lam Dong', weightKg: 12.5 });
  s.updateBatch('A', { lot: 'Cau Dat' }); // a field not given stays as it was
  expect(s.getBatch('A')!.meta).toMatchObject({ lot: 'Cau Dat', weightKg: 12.5 });
});

test('insertEdit and listEdits keep the history of a batch in order', () => {
  const s = open();
  s.createBatch(meta('A'));
  s.createBatch(meta('B', 2000));
  s.insertEdit({ batchId: 'A', field: 'lot', oldValue: 'Cau Dat', newValue: 'Lam Dong', editedBy: 'Lan', at: 5000 });
  s.insertEdit({ batchId: 'A', field: 'species', oldValue: null, newValue: 'arabica', editedBy: 'Lan', at: 5000 });
  s.insertEdit({ batchId: 'B', field: 'weightKg', oldValue: '15', newValue: '12.5', editedBy: 'Binh', at: 6000 });
  expect(s.listEdits('A')).toEqual([
    { field: 'lot', oldValue: 'Cau Dat', newValue: 'Lam Dong', editedBy: 'Lan', at: 5000 },
    { field: 'species', oldValue: null, newValue: 'arabica', editedBy: 'Lan', at: 5000 },
  ]);
  expect(s.listEdits('B')).toEqual([{ field: 'weightKg', oldValue: '15', newValue: '12.5', editedBy: 'Binh', at: 6000 }]);
  expect(s.listEdits('nope')).toEqual([]);
});

test('a database read before its migration never gives species: undefined', () => {
  const file = dbFile();
  oldDb(file, 2); // a v2 database has no species column
  const ro = Store.openReadonly(file);
  opened.push(ro);
  // The row has no `species` column, which reads as undefined: the meta must not carry the key at all.
  expect('species' in ro.getOpenBatch()!).toBe(false);
});

test('a version 3 database gains the mail language; mails already queued have none', () => {
  const file = dbFile();
  mkdirSync(dirname(file), { recursive: true });
  const raw = new Database(file);
  raw.pragma('foreign_keys = OFF');
  raw.exec(SCHEMA_V1);
  raw.exec(SCHEMA_V2);
  raw.exec(SCHEMA_V3);
  raw.exec("INSERT INTO outbox (batch_id, to_addr, status, next_at, created_at) VALUES ('PS-1', 'a@b.co', 'queued', 0, 0)");
  raw.pragma('user_version = 3');
  raw.close();
  expect(open(file).dueEmails(1)).toMatchObject([{ to: 'a@b.co', locale: null }]);
});
