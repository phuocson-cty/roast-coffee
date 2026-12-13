import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { FlowState, PromptKind } from '@roast/client';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { LanguageSelect } from './LanguageSelect';

export interface PromptDialogProps {
  locale: Locale;
  prompt: NonNullable<FlowState['prompt']>;
  error: FlowState['error'];
  /** `language`: the one picked for the report. */
  onSubmit(value: string, language: Locale): void;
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
  // The screen's language until another is picked; kept while a refused send is corrected.
  const [picked, setPicked] = useState<Locale | null>(null);
  const language = picked ?? locale;
  const sending = prompt.sending === true;

  const submit = (e?: FormEvent): void => {
    e?.preventDefault();
    if (sending) return;
    onSubmit(value, language);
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
        <LanguageSelect value={language} label={t(locale, 'web.lang.label')} onChange={setPicked} />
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
