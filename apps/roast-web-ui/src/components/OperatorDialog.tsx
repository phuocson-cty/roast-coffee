import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { t, type Locale } from '@roast/i18n';
import { OPERATOR_MAX } from '@roast/protocol/browser';

export interface OperatorDialogProps {
  locale: Locale;
  onSave(name: string): void;
  /** Names used on this device before, newest first: shown as buttons above the field. */
  recent?: readonly string[];
  /** The name in use now (left out of the buttons). Empty on first run. */
  current?: string;
  /** Given when the dialog was opened from Settings: it can be cancelled (and says the connection restarts). First run has none. */
  onCancel?: () => void;
}

/** Asks who is roasting: first run (until a name is stored), or from Settings to change it (cancellable). */
export function OperatorDialog({ locale, onSave, recent = [], current = '', onCancel }: OperatorDialogProps) {
  const [name, setName] = useState('');
  const trimmed = name.trim();
  const picks = recent.filter((n) => n.toLowerCase() !== current.toLowerCase());
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (trimmed !== '') onSave(trimmed);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && onCancel) {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };
  return (
    <div className="overlay" role="presentation">
      <form className="dialog operator" role="dialog" aria-modal="true" aria-labelledby="operator-title" onSubmit={submit} onKeyDown={onKeyDown}>
        <h2 id="operator-title">{t(locale, 'web.operator.title')}</h2>
        {onCancel && <p className="why">{t(locale, 'web.dev.changeWarn')}</p>}
        {picks.length > 0 && (
          <div className="op-recent" role="group" aria-label={t(locale, 'web.dev.recent')}>
            <span className="op-recent-l">{t(locale, 'web.dev.recent')}</span>
            <div className="op-picks">
              {picks.map((n) => (
                <button key={n} type="button" className="btn op-pick" title={n} onClick={() => onSave(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="field">
          <input
            autoFocus
            type="text"
            value={name}
            maxLength={OPERATOR_MAX}
            placeholder={t(locale, 'web.operator.placeholder')}
            aria-label={t(locale, 'web.operator.title')}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="dialog-actions">
          {onCancel && (
            <button type="button" className="btn" onClick={onCancel}>
              {t(locale, 'web.pin.cancel')}
            </button>
          )}
          <button type="submit" className="btn main" disabled={trimmed === ''}>
            {t(locale, 'web.operator.save')}
          </button>
        </div>
      </form>
    </div>
  );
}
