import { useCallback, useEffect, useRef, useState } from 'react';
import type { SessionState } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import { errorText } from '../app/errorText';
import { restoreFocus } from '../app/restoreFocus';
import { restartNotice, restartNoticeKey } from './restart';
import type { SettingsApi } from './useSettings';

export interface ResetDialogState {
  open: boolean;
  busy: boolean;
  error: string | null;
  ask(): void;
  cancel(): void;
  confirm(): Promise<void>;
}

/**
 * The life of the reset dialog: opened from the Settings card, closed by Cancel/Esc or by a successful reset. A failure
 * (a refused PIN, a roast started meanwhile) stays in the dialog. After it closes the focus goes back to where it was.
 * Lives in App because the dialog must be a direct child of the app root, next to the PIN dialog.
 */
export function useResetDialog(api: SettingsApi, state: SessionState, locale: Locale, notify: (text: string, kind: 'info' | 'error') => void): ResetDialogState {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const busyRef = useRef(false); // synchronous: a double click must not send two resets
  const live = useRef({ api, state, locale, notify });
  live.current = { api, state, locale, notify };

  const close = useCallback((): void => {
    setOpen(false);
    const back = returnTo.current;
    returnTo.current = null;
    restoreFocus(back);
  }, []);

  const ask = useCallback((): void => {
    const active = document.activeElement;
    returnTo.current = active instanceof HTMLElement ? active : null;
    setError(null);
    setOpen(true);
  }, []);

  const cancel = useCallback((): void => {
    setError(null);
    close();
  }, [close]);

  const confirm = useCallback(async (): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const result = await live.current.api.reset().finally(() => {
      busyRef.current = false;
    });
    setBusy(false);
    const { state: s, locale: l, notify: say } = live.current;
    if (!result.ok) {
      setError(errorText(l, result));
      return;
    }
    close();
    const done = t(l, 'web.reset.done');
    say(result.value.restartRequired ? `${done} ${t(l, restartNoticeKey(restartNotice(result.value, s)))}` : done, 'info');
  }, [close]);

  // The link dropping or a stale open dialog never outlives the app.
  useEffect(() => () => void (returnTo.current = null), []);

  return { open, busy, error, ask, cancel, confirm };
}
