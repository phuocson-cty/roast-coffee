import { useCallback, useEffect, useRef, useState } from 'react';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { attemptPin, type BridgeOpFn } from '../app/pinModel';
import { restoreFocus } from '../app/restoreFocus';
import { createOpenings } from './openings';

export interface ChangePinState {
  open: boolean;
  busy: boolean;
  error: MessageKey | null;
  /** Rises after a refusal so the dialog remounts with empty fields. */
  attempt: number;
  ask(): void;
  cancel(): void;
  submit(pin: string, confirm: string | undefined, current: string | undefined): Promise<void>;
}

/**
 * The life of the change-PIN dialog, opened from the Device card (never by the PIN gate). A refusal stays in the dialog and
 * clears its fields; success closes it with a toast (the bridge has re-locked every other tab). The three PINs live only in
 * the arguments of `submit`. Focus goes back to the button that opened it.
 */
export function useChangePin(bridgeOp: BridgeOpFn, locale: Locale, notify: (text: string, kind: 'info' | 'error') => void): ChangePinState {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [attempt, setAttempt] = useState(0);
  const returnTo = useRef<HTMLElement | null>(null);
  const openings = useRef(createOpenings()).current;
  const live = useRef({ bridgeOp, locale, notify });
  live.current = { bridgeOp, locale, notify };

  const close = useCallback((): void => {
    openings.close();
    setOpen(false);
    setBusy(false);
    setError(null);
    const back = returnTo.current;
    returnTo.current = null;
    restoreFocus(back);
  }, [openings]);

  const ask = useCallback((): void => {
    const active = document.activeElement;
    returnTo.current = active instanceof HTMLElement ? active : null;
    openings.open(); // its own token and its own guard: an answer of an older opening cannot reach this one
    setError(null);
    setBusy(false);
    setOpen(true);
  }, [openings]);

  const submit = useCallback(
    async (pin: string, confirm: string | undefined, current: string | undefined): Promise<void> => {
      const token = openings.begin();
      if (token === null) return;
      setBusy(true);
      try {
        const outcome = await attemptPin('change', pin, confirm, live.current.bridgeOp, current);
        if (outcome.kind === 'unlocked') {
          // Said even when the dialog was cancelled meanwhile: the PIN did change. A newer opening is left as it is.
          if (openings.current(token)) close();
          live.current.notify(t(live.current.locale, 'web.pin.changed'), 'info');
          return;
        }
        if (!openings.current(token)) return; // cancelled (or opened anew) while the answer was on its way
        setError(outcome.error);
        setAttempt((n) => n + 1);
        setBusy(false);
      } finally {
        openings.end(token);
      }
    },
    [close, openings],
  );

  useEffect(() => () => void (returnTo.current = null), []);

  return { open, busy, error, attempt, ask, cancel: close, submit };
}
