import { existsSync, readdirSync, unlinkSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Store } from './store.js';

/** How many daily copies to keep. */
export const KEEP_BACKUPS = 14;
/** Backups start at this local hour or later. */
const BACKUP_HOUR = 3;
const BACKUP_NAME = /^roast-\d{8}\.db$/;

export const backupFileName = (ymd: string): string => `roast-${ymd}.db`;

/** The local calendar date (`YYYYMMDD`) and hour (0-23) of `now` in `timeZone`. */
export function localDateParts(now: Date, timeZone: string): { ymd: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { ymd: `${get('year')}${get('month')}${get('day')}`, hour: Number(get('hour')) };
}

/** True when the clock is synced, it is 03:00 local or later, and no backup of the local date exists yet. */
export function backupDue(o: { now: Date; timeZone: string; clockSynced: boolean; files: string[] }): boolean {
  if (!o.clockSynced) return false;
  const { ymd, hour } = localDateParts(o.now, o.timeZone);
  if (hour < BACKUP_HOUR) return false;
  return !o.files.includes(backupFileName(ymd));
}

/**
 * Backs the database up to `<dir>/roast-<ymd>.db`: into a temp file first, checked with `PRAGMA quick_check`, then renamed
 * into place, then older copies beyond the newest 14 are removed. A failure removes the temp file and rejects; the earlier
 * copies are never touched.
 */
export async function runBackup(store: Store, dir: string, ymd: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const target = join(dir, backupFileName(ymd));
  const tmp = join(dir, `.roast-${ymd}.db.tmp`);
  await removeTemp(tmp);
  try {
    await store.backupTo(tmp);
    checkDatabase(tmp);
    await removeTemp(tmp, false); // the check leaves empty -wal and -shm files beside a WAL database
    await rename(tmp, target);
  } catch (e) {
    await removeTemp(tmp);
    throw e;
  }
  pruneBackups(dir, KEEP_BACKUPS);
  return target;
}

/** Opens `file` read-only, requires `quick_check` to say `ok`, and closes it again (an open handle blocks a rename on Windows). */
function checkDatabase(file: string): void {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const result = db.pragma('quick_check', { simple: true });
    if (result !== 'ok') throw new Error(`the backup failed its integrity check: ${String(result)}`);
  } finally {
    db.close();
  }
}

/** Removes the SQLite side files of a temp file, and the temp file itself unless `withFile` is false. */
async function removeTemp(tmp: string, withFile = true): Promise<void> {
  for (const f of [...(withFile ? [tmp] : []), `${tmp}-wal`, `${tmp}-shm`, `${tmp}-journal`]) await rm(f, { force: true });
}

/** Removes the oldest `roast-YYYYMMDD.db` files beyond `keep`; returns their names. Touches no other file. */
export function pruneBackups(dir: string, keep: number): string[] {
  if (!existsSync(dir)) return [];
  const names = readdirSync(dir).filter((n) => BACKUP_NAME.test(n)).sort();
  const removed = names.slice(0, Math.max(0, names.length - keep));
  for (const n of removed) unlinkSync(join(dir, n));
  return removed;
}
