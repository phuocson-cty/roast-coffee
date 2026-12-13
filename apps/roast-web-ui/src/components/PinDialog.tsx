import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import type { PinMode } from '../app/pinModel';

export interface PinDialogProps {
  locale: Locale;
  mode: PinMode;
  /** The i18n key of the last refusal, or null. */
  error: MessageKey | null;
  /** An answer from the bridge is awaited: the buttons wait. */
  busy: boolean;
  /** `confirm` is set for create and change; `current` only for change. */
  onSubmit(pin: string, confirm?: string, current?: string): void;
  onCancel(): void;
}

const MAX_PIN = 8;
const digitsOnly = (v: string): string => v.replace(/\D/g, '').slice(0, MAX_PIN);

interface PinFieldProps {
  label: string;
  value: string;
  onChange(value: string): void;
  autoFocus?: boolean;
}

/** One typed PIN: a password field with a numeric keypad, no autofill, never echoed. */
function PinField({ label, value, onChange, autoFocus }: PinFieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        autoFocus={autoFocus}
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={MAX_PIN}
        value={value}
        onChange={(e) => onChange(digitsOnly(e.target.value))}
      />
    </label>
  );
}

/**
 * Asks for the PIN: a new one (twice) when none is set, the existing one to unlock, or, from the Settings card, the current
 * one plus a new one (twice). The PIN is a typed secret: password fields, no autofill, kept in this component's state only.
 * The parent remounts it (a new `key`) after a refusal, which clears the fields and puts the focus back on the first one.
 */
export function PinDialog({ locale, mode, error, busy, onSubmit, onCancel }: PinDialogProps) {
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [current, setCurrent] = useState('');
  const creating = mode === 'create';
  const changing = mode === 'change';

  const submit = (e?: FormEvent): void => {
    e?.preventDefault();
    if (busy) return;
    if (changing) onSubmit(pin, confirm, current);
    else onSubmit(pin, creating ? confirm : undefined);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };

  return (
    <div className="overlay" role="presentation">
      <form className="dialog pin" role="dialog" aria-modal="true" aria-labelledby="pin-title" aria-describedby={changing ? undefined : 'pin-why'} onSubmit={submit} onKeyDown={onKeyDown}>
        <h2 id="pin-title">{t(locale, changing ? 'web.pin.changeTitle' : 'web.pin.title')}</h2>
        {!changing && (
          <p id="pin-why" className="why">
            {t(locale, 'web.pin.why')}
          </p>
        )}
        {changing && <PinField autoFocus label={t(locale, 'web.pin.current')} value={current} onChange={setCurrent} />}
        <PinField
          autoFocus={!changing}
          label={t(locale, changing ? 'web.pin.new' : creating ? 'web.pin.create' : 'web.pin.enter')}
          value={pin}
          onChange={setPin}
        />
        {(creating || changing) && <PinField label={t(locale, 'web.pin.confirm')} value={confirm} onChange={setConfirm} />}
        {error && (
          <p className="error" role="alert">
            {t(locale, error)}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>
            {t(locale, 'web.pin.cancel')}
          </button>
          <button type="submit" className="btn main" disabled={busy}>
            {t(locale, 'web.pin.ok')}
          </button>
        </div>
      </form>
    </div>
  );
}
