import type { ChipId } from '@roast/client';

/** What is read and written: the browser's storage, or anything shaped like it. */
export type ChipStorage = Pick<Storage, 'getItem' | 'setItem'>;

const IDS: readonly ChipId[] = ['material', 'kg'];
const key = (batchId: string): string => `roast.chips.${batchId}`;

/**
 * Which chips were already answered on a batch, so a reload does not ask again. Only the ids are kept, per batch; nothing else
 * about the question or the answer. A corrupt value, or a storage that refuses, reads as nothing answered (asking twice is harmless).
 */
export function loadConfirmed(storage: ChipStorage, batchId: string): Set<ChipId> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(key(batchId)) ?? '[]');
    if (!Array.isArray(parsed)) return new Set();
    return new Set(IDS.filter((id) => parsed.includes(id)));
  } catch {
    return new Set();
  }
}

export function saveConfirmed(storage: ChipStorage, batchId: string, set: ReadonlySet<ChipId>): void {
  try {
    storage.setItem(key(batchId), JSON.stringify(IDS.filter((id) => set.has(id))));
  } catch {
    // private mode or a full quota: the answers last until the page closes
  }
}

/** The browser storage, or one that holds nothing when the browser refuses access (private mode) or there is no window. */
export function browserChipStorage(): ChipStorage {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {} };
  }
}
