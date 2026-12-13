import type { BatchData } from '@roast/protocol/browser';

export type Load = { kind: 'loading' } | { kind: 'ready'; data: BatchData } | { kind: 'error'; message: string };

export type ReadResult = { ok: true; value: unknown } | { ok: false; message: string };

/**
 * What a weight saved for `savedId` asks for: the list is always read again; the open detail only when it is still that
 * batch (the operator may have opened another one while the save was on its way: a refresh of the old one would take
 * the place of the new one's read).
 */
export function afterSave(savedId: string, currentId: string | null): { reloadList: true; refreshDetail: boolean } {
  return { reloadList: true, refreshDetail: savedId === currentId };
}

/**
 * The state after the answer of a `get_batch` for `id`. A silent refresh that fails keeps the batch already on screen (a
 * dropped link must not wipe what the operator is reading or typing next to); with nothing of that batch on screen, the
 * error is shown.
 */
export function nextLoad(prev: Load, id: string, silent: boolean, result: ReadResult): Load {
  if (result.ok) return { kind: 'ready', data: result.value as BatchData };
  if (silent && prev.kind === 'ready' && prev.data.meta.id === id) return prev;
  return { kind: 'error', message: result.message };
}
