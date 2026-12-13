import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { t, type Locale } from '@roast/i18n';
import { resetAllowed } from '../../settings/resetConfirm';

export interface ResetDialogProps {
  locale: Locale;
  /** The reset was sent and its answer is awaited: nothing can be pressed. */
  busy: boolean;
  /** The failure of the last try, in the screen language, or null. */
  error: string | null;
  onConfirm(): void;
  onCancel(): void;
}

/**
 * Confirms the reset: says what goes and what stays, and asks for the word. Cancel and Esc close it; the danger button
 * stays disabled until the typed word matches. The parent makes everything behind it inert while it is open.
 */
export function ResetDialog({ locale, busy, error, onConfirm, onCancel }: ResetDialogProps) {
  const [typed, setTyped] = useState('');
  const word = t(locale, 'web.reset.word');
  const ok = resetAllowed(typed, word);

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (ok && !busy) onConfirm();
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!busy) onCancel();
    }
  };

  return (
    <div className="overlay" role="presentation">
      <form className="dialog reset" role="dialog" aria-modal="true" aria-labelledby="reset-title" aria-describedby="reset-why" onSubmit={submit} onKeyDown={onKeyDown}>
        <h2 id="reset-title">{t(locale, 'web.reset.title')}</h2>
        <div id="reset-why" className="reset-why">
          <p>{t(locale, 'web.reset.what')}</p>
          <p>{t(locale, 'web.reset.kept')}</p>
          <p className="warn-hint">{t(locale, 'web.reset.warn')}</p>
        </div>
        <label className="field">
          <span>{t(locale, 'web.reset.typeWord', { word })}</span>
          <input
            autoFocus
            type="text"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={typed}
            disabled={busy}
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            {t(locale, 'web.reset.cancel')}
          </button>
          <button type="submit" className="btn danger solid" disabled={!ok || busy}>
            {busy ? t(locale, 'web.set.saving') : t(locale, 'web.reset.confirm')}
          </button>
        </div>
      </form>
    </div>
  );
}
