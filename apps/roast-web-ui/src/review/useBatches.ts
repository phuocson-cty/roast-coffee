import { useCallback, useEffect, useRef, useState } from 'react';
import type { Result } from '@roast/core';
import type { Locale } from '@roast/i18n';
import type { BatchListItem, Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { createLatest } from './latest';

export interface Batches {
  /** `null` until the first answer arrives. A failed reload keeps the rows already shown. */
  items: BatchListItem[] | null;
  /** The failure of the last load, in the screen language. */
  error: string | null;
  reload(): void;
}

const LIMIT = 200;

/**
 * The batch list: loaded when the link is up and again on `reload`. A late answer of an older request is dropped
 * (`createLatest`), so a slow first load cannot overwrite a newer reload. Never throws.
 */
export function useBatches(send: (c: Command) => Promise<Result<unknown>>, connected: boolean, locale: Locale): Batches {
  const [items, setItems] = useState<BatchListItem[] | null>(null);
  const [error, setError] = useState<Extract<Result<unknown>, { ok: false }> | null>(null);
  const latest = useRef(createLatest());
  const sendRef = useRef(send);
  sendRef.current = send;

  const reload = useCallback((): void => {
    const token = latest.current.next();
    setError(null);
    void Promise.resolve()
      .then(() => sendRef.current({ cmd: 'list_batches', limit: LIMIT }))
      .then(
        (result) => result,
        (err: unknown): Result<never> => ({ ok: false, code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) }),
      )
      .then((result) => {
        if (!latest.current.isCurrent(token)) return;
        if (result.ok) {
          setItems(Array.isArray(result.value) ? (result.value as BatchListItem[]) : []);
        } else {
          setError(result);
          setItems((prev) => prev ?? []);
        }
      });
  }, []);

  useEffect(() => {
    if (connected) reload();
  }, [connected, reload]);

  // Leaving the screen: an answer still on its way must not set state.
  useEffect(() => {
    const l = latest.current;
    return () => void l.next();
  }, []);

  return { items, error: error === null ? null : errorText(locale, error), reload };
}
