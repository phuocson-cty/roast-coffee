import { OPERATOR_MAX } from '@roast/protocol/browser';

/** The operator names this device has used, newest first, for the picker. Names are not secrets. */
export const RECENT_KEY = 'roast.operators';

const KEEP = 8;

export type RecentStorage = Pick<Storage, 'getItem' | 'setItem'>;

const valid = (name: string): boolean => name.length >= 1 && name.length <= OPERATOR_MAX;
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The stored list; a missing, unreadable or corrupt value reads as empty, and entries that are not names are dropped. */
export function loadRecent(storage: RecentStorage): string[] {
  try {
    const raw = storage.getItem(RECENT_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const name = item.trim();
      if (valid(name) && !out.some((n) => same(n, name))) out.push(name);
    }
    return out.slice(0, KEEP);
  } catch {
    return [];
  }
}

/** Writes the list. A failed write (private mode, a full quota) is swallowed: the caller keeps the list in memory (see `addRecent`). */
export function persistRecent(storage: RecentStorage, list: readonly string[]): void {
  try {
    storage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // the list lives on in the caller's memory until the page closes
  }
}

/** Pure: `name` first (trimmed; an entry that differs only in case goes), at most 8. A name of 0 or over 40 characters changes nothing. */
export function addRecent(list: readonly string[], name: string): string[] {
  const trimmed = name.trim();
  if (!valid(trimmed)) return [...list];
  return [trimmed, ...list.filter((n) => !same(n, trimmed))].slice(0, KEEP);
}

/** Reads the stored list, adds `name`, stores and returns it (the stored list is the base: use `addRecent` when the list is kept in memory). */
export function pushRecent(storage: RecentStorage, name: string): string[] {
  const current = loadRecent(storage);
  const next = addRecent(current, name);
  if (next.length !== current.length || next[0] !== current[0]) persistRecent(storage, next);
  return next;
}

/** Forgets `name` (case-insensitively), stores and returns the list. */
export function removeRecent(storage: RecentStorage, name: string): string[] {
  const current = loadRecent(storage);
  const next = current.filter((n) => !same(n, name.trim()));
  if (next.length !== current.length) persistRecent(storage, next);
  return next;
}
