import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { FlowState, PromptKind } from '@roast/client';
import { t, type Locale, type MessageKey } from '@roast/i18n';

export interface PromptDialogProps {
  locale: Locale;
  prompt: NonNullable<FlowState['prompt']>;
  error: FlowState['error'];
  onSubmit(value: string): void;
  onCancel(): void;
}

const TITLE: Record<PromptKind, MessageKey> = { email: 'prompt.email' };

const MAX: Record<PromptKind, number> = { email: 254 };

/**
 * The dialog of the flow's one prompt (the email recipient); a note has none, it logs from the dock.
 * It keeps the typed text itself and hands it to the flow on submit; the flow decides what is valid (its error is shown here), and `x`, Esc or the cancel button close it.
 */
export function PromptDialog({ locale, prompt, error, onSubmit, onCancel }: PromptDialogProps) {
  const [value, setValue] = useState(prompt.values[0] ?? '');
  const sending = prompt.sending === true;

  const submit = (e?: FormEvent): void => {
    e?.preventDefault();
    if (sending) return;
    onSubmit(value);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };

  const titleId = 'prompt-title';

  return (
    <div className="overlay" role="presentation">
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={submit} onKeyDown={onKeyDown}>
        <h2 id={titleId}>{t(locale, TITLE[prompt.kind])}</h2>
        <label className="field">
          <input
            autoFocus
            type="text"
            inputMode="email"
            value={value}
            maxLength={MAX[prompt.kind]}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label={t(locale, TITLE[prompt.kind])}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {t(locale, error)}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>
            {t(locale, 'web.prompt.cancel')}
          </button>
          <button type="submit" className="btn main" disabled={sending}>
            {sending ? t(locale, 'web.prompt.sending') : t(locale, 'web.prompt.ok')}
          </button>
        </div>
      </form>
    </div>
  );
}
