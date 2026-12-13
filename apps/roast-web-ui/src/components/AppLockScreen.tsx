import { useState, type FormEvent } from 'react';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import type { LoginFailure } from '../net/appAuth';

/** The app PIN may be any text of 4 to 64 characters (the server's rule). */
export const MAX_APP_PIN = 64;

const REASON_KEY: Record<LoginFailure, MessageKey> = {
  wrong_pin: 'web.lock.wrong',
  locked_out: 'web.lock.lockedOut',
  failed: 'web.lock.failed',
};

export interface AppLockScreenProps {
  locale: Locale;
  /** Why the last try failed, or null. Says nothing beyond that: a wrong PIN and a lock-out reveal nothing else. */
  reason: LoginFailure | null;
  /** A sign-in is under way: the button waits. */
  busy: boolean;
  onSubmit(pin: string): void;
}

/**
 * The whole page while the app PIN is asked for: nothing sits behind it and nothing is connected. The PIN is a typed secret:
 * a password field, no autofill, kept in this component's state only, and cleared after every try.
 */
export function AppLockScreen({ locale, reason, busy, onSubmit }: AppLockScreenProps) {
  const [pin, setPin] = useState('');
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (busy || pin === '') return;
    onSubmit(pin);
    setPin('');
  };
  return (
    <main className="lockpage">
      <form className="dialog pin lock" aria-labelledby="lock-title" onSubmit={submit}>
        <h1 id="lock-title">{t(locale, 'web.lock.title')}</h1>
        <label className="field">
          <span>{t(locale, 'web.lock.prompt')}</span>
          <input
            autoFocus
            type="password"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={MAX_APP_PIN}
            value={pin}
            readOnly={busy}
            onChange={(e) => setPin(e.target.value)}
          />
        </label>
        {reason && (
          <p className="error" role="alert">
            {t(locale, REASON_KEY[reason])}
          </p>
        )}
        <div className="dialog-actions">
          <button type="submit" className="btn main" disabled={busy || pin === ''}>
            {t(locale, 'web.lock.ok')}
          </button>
        </div>
      </form>
    </main>
  );
}
