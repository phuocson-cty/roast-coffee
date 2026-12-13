import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, expect, test, vi } from 'vitest';
import type { BatchMeta } from '@roast/core';
import { backupDue, backupFileName, pruneBackups, runBackup } from '../src/backup.js';
import { loadConfig } from '../src/config.js';
import { Roastd } from '../src/daemon.js';
import { Store } from '../src/store.js';
import { FakeClock, ScriptedDriver, TEST_PROFILE, tempDir } from './helpers.js';

const TZ = 'Asia/Ho_Chi_Minh'; // UTC+7, no daylight saving
const HCM = (iso: string) => new Date(`${iso}+07:00`);

vi.setConfig({ testTimeout: 20_000 });
const waitFor = <T>(fn: () => T | Promise<T>) => vi.waitFor(fn, { timeout: 10_000 });
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const meta = (id: string): BatchMeta => ({
  id, lot: 'Cau Dat', weightKg: 15, roastedKg: null, operator: 'Lan', profileId: 'simulator',
  chargeAt: 1000, endedAt: null, status: 'roasting',
});

function openStore(dir: string, batches = 2): Store {
  const store = Store.open(join(dir, 'roast.db'));
  cleanups.push(() => store.close());
  for (let i = 1; i <= batches; i++) store.createBatch(meta(`PS-20261207-0${i}`));
  return store;
}

const due = (now: Date, o: { clockSynced?: boolean; files?: string[] } = {}) =>
  backupDue({ now, timeZone: TZ, clockSynced: o.clockSynced ?? true, files: o.files ?? [] });

test('backup waits for a synced clock', () => {
  const now = HCM('2026-12-08T04:00:00');
  expect(due(now, { clockSynced: false })).toBe(false);
  expect(due(now, { clockSynced: true })).toBe(true);
});

test('backup waits until 03:00 local', () => {
  // 02:59 in Ho Chi Minh is 19:59 UTC the day before
  expect(due(new Date('2026-12-07T19:59:00Z'))).toBe(false);
  expect(due(new Date('2026-12-07T20:00:00Z'))).toBe(true);
  expect(due(HCM('2026-12-08T23:59:00'))).toBe(true);
  expect(due(HCM('2026-12-08T00:00:00'))).toBe(false);
});

test('one backup per local day', () => {
  expect(backupFileName('20261208')).toBe('roast-20261208.db');
  const now = HCM('2026-12-08T05:00:00');
  expect(due(now, { files: ['roast-20261208.db'] })).toBe(false);
  expect(due(now, { files: ['roast-20261207.db', 'notes.txt'] })).toBe(true);
  // the local date decides, not the UTC date: 23:30 UTC on the 7th is 06:30 local on the 8th
  expect(due(new Date('2026-12-07T23:30:00Z'), { files: ['roast-20261207.db'] })).toBe(true);
  expect(due(new Date('2026-12-07T23:30:00Z'), { files: ['roast-20261208.db'] })).toBe(false);
});

test('backup is a valid database', async () => {
  const dir = tempDir('roastd-backup-');
  const store = openStore(dir, 3);
  const out = join(dir, 'backups');
  const file = await runBackup(store, out, '20261208');
  expect(file).toBe(join(out, 'roast-20261208.db'));
  expect(readdirSync(out)).toEqual(['roast-20261208.db']);
  const copy = Store.openReadonly(file);
  try {
    expect(copy.countBatches()).toBe(store.countBatches());
    expect(copy.countBatches()).toBe(3);
  } finally {
    copy.close();
  }
  const raw = new Database(file, { readonly: true });
  try {
    expect(raw.pragma('quick_check', { simple: true })).toBe('ok');
  } finally {
    raw.close();
  }
});

test('backup works from a read-only connection beside the writer', async () => {
  const dir = tempDir('roastd-backup-ro-');
  const writer = openStore(dir, 2);
  const reader = Store.openReadonly(join(dir, 'roast.db'));
  cleanups.push(() => reader.close());
  writer.createBatch(meta('PS-20261207-03')); // written after the reader opened
  const file = await runBackup(reader, join(dir, 'backups'), '20261208');
  expect(readdirSync(join(dir, 'backups'))).toEqual(['roast-20261208.db']); // before the copy is opened: that leaves -wal and -shm
  const copy = Store.openReadonly(file);
  try {
    expect(copy.countBatches()).toBe(3);
  } finally {
    copy.close();
  }
});

test('prune keeps the newest 14 and ignores other files', () => {
  const dir = tempDir('roastd-prune-');
  const names: string[] = [];
  for (let d = 1; d <= 17; d++) names.push(`roast-202611${String(d).padStart(2, '0')}.db`);
  const others = ['.roast-20261201.db.tmp', 'roast-2026111.db', 'roast-20261101.db.bak', 'roast-abcdefgh.db', 'notes.txt', 'xroast-20261101.db'];
  for (const n of [...names, ...others]) writeFileSync(join(dir, n), 'x');
  const removed = pruneBackups(dir, 14);
  expect(removed).toEqual(names.slice(0, 3));
  expect(readdirSync(dir).sort()).toEqual([...names.slice(3), ...others].sort());
  expect(pruneBackups(dir, 14)).toEqual([]);
  expect(pruneBackups(join(dir, 'missing'), 14)).toEqual([]);
});

test('runBackup prunes to 14 after a good backup', async () => {
  const dir = tempDir('roastd-backup-prune-');
  const store = openStore(dir);
  const out = join(dir, 'backups');
  mkdirSync(out);
  for (let d = 1; d <= 14; d++) writeFileSync(join(out, `roast-202611${String(d).padStart(2, '0')}.db`), 'x');
  await runBackup(store, out, '20261208');
  const files = readdirSync(out).sort();
  expect(files).toHaveLength(14);
  expect(files).not.toContain('roast-20261101.db');
  expect(files).toContain('roast-20261208.db');
});

test('no temp file is left after a failed check', async () => {
  const dir = tempDir('roastd-backup-fail-');
  const out = join(dir, 'backups');
  mkdirSync(out);
  const earlier = join(out, 'roast-20261207.db');
  writeFileSync(earlier, 'yesterday');
  const bad = { backupTo: async (f: string) => writeFileSync(f, 'this is not a database'.repeat(500)) } as unknown as Store;
  await expect(runBackup(bad, out, '20261208')).rejects.toThrow();
  expect(readdirSync(out)).toEqual(['roast-20261207.db']);
  expect(readFileSync(earlier, 'utf8')).toBe('yesterday');

  const broken = {
    backupTo: async () => {
      throw new Error('disk full');
    },
  } as unknown as Store;
  await expect(runBackup(broken, out, '20261208')).rejects.toThrow('disk full');
  expect(readdirSync(out)).toEqual(['roast-20261207.db']);
});

// ---- the daemon schedule ----------------------------------------------------------

// 2026-12-07 08:00 in the machine's own zone, which is the zone the daemon reads
const T0 = new Date(2026, 11, 7, 8, 0, 0).getTime();
const localYmd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

function makeDaemon(opts: { synced?: () => boolean; start?: number } = {}) {
  const dir = tempDir('roastd-backup-daemon-');
  const clock = new FakeClock(opts.start ?? T0);
  const config = loadConfig(join(dir, 'none.yaml'));
  config.paths.dataDir = dir;
  config.paths.logsDir = join(dir, 'roast-logs');
  config.paths.backupsDir = join(dir, 'roast-backups');
  const store = Store.open(join(dir, 'roast.db'));
  const logs: string[] = [];
  const daemon = new Roastd({
    config, store, driver: new ScriptedDriver(clock), profile: TEST_PROFILE, clock,
    clockSynced: async () => opts.synced?.() ?? true, requestExit: () => {}, log: (m) => logs.push(m),
  });
  cleanups.push(() => store.close(), () => daemon.stop()); // runs in reverse: stop, then close
  const backups = () => (existsSync(config.paths.backupsDir) ? readdirSync(config.paths.backupsDir).sort() : []);
  return { dir, clock, config, store, daemon, logs, backups };
}

const settle = () => new Promise((r) => setTimeout(r, 400));

test('the daemon backs up 60 s after start, then once per day', async () => {
  const m = makeDaemon();
  await m.daemon.start();
  expect(m.backups()).toEqual([]);
  await m.clock.advance(59_000);
  await settle();
  expect(m.backups()).toEqual([]);
  await m.clock.advance(1000);
  await waitFor(() => expect(m.backups()).toEqual([`roast-${localYmd(T0)}.db`]));
  // later checks the same day do nothing
  await m.clock.advance(2 * 3600_000);
  await settle();
  expect(m.backups()).toEqual([`roast-${localYmd(T0)}.db`]);
  // the next local day: a second file
  await m.clock.advance(24 * 3600_000);
  await waitFor(() => expect(m.backups()).toHaveLength(2));
  expect(m.logs.filter((l) => l.startsWith('backup failed'))).toEqual([]);
}, 60_000); // simulates 26 h of 1 Hz ticks: about 7 s alone, longer than the 20 s default under a parallel full run

test('the daemon waits for a synced clock', async () => {
  let synced = false;
  const m = makeDaemon({ synced: () => synced });
  await m.daemon.start();
  await m.clock.advance(61_000);
  await settle();
  expect(m.backups()).toEqual([]);
  synced = true;
  await m.clock.advance(30 * 60_000);
  await waitFor(() => expect(m.backups()).toHaveLength(1));
});

test('the daemon makes no backup while a batch is roasting', async () => {
  const m = makeDaemon();
  await m.daemon.start();
  const r = await m.daemon.handle({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan');
  expect(r.ok).toBe(true);
  await m.clock.advance(61_000);
  await settle();
  expect(m.backups()).toEqual([]);
  await m.clock.advance(30 * 60_000);
  await settle();
  expect(m.backups()).toEqual([]);
  expect((await m.daemon.handle({ cmd: 'drop' }, 'Lan')).ok).toBe(true);
  // the summary screen is not a roast: the next check backs up
  await m.clock.advance(30 * 60_000);
  await waitFor(() => expect(m.backups()).toHaveLength(1));
});

test('the daemon logs a failed backup and carries on', async () => {
  const m = makeDaemon();
  // a file where the folder should be: mkdir fails
  writeFileSync(m.config.paths.backupsDir, 'in the way');
  await m.daemon.start();
  await m.clock.advance(60_000);
  await waitFor(() => expect(m.logs.some((l) => l.startsWith('backup failed: '))).toBe(true));
});

test('stop clears the backup timers', async () => {
  const m = makeDaemon();
  await m.daemon.start();
  await m.daemon.stop();
  const left = m.clock.pending();
  await m.clock.advance(3600_000);
  await settle();
  expect(m.backups()).toEqual([]);
  expect(m.clock.pending()).toBe(left);
  expect(left).toBe(0);
});
