import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Result } from '@roast/core';
import { parseRecipient } from '@roast/client';
import { t, type Locale } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { LanguageSelect } from './LanguageSelect';

export interface EmailBoxProps {
  batchId: string;
  /** The recipient offered first (the last one used, or the configured default). */
  defaultTo: string | null;
  locale: Locale;
  /** The gated send: the PIN dialog opens from it when the connection is locked. */
  send(c: Command): Promise<Result<unknown>>;
  notify(text: string, kind: 'info' | 'error'): void;
}

/** The recipient and the send button for a dropped batch. An empty or malformed address is refused here, before any send. */
export function EmailBox({ batchId, defaultTo, locale, send, notify }: EmailBoxProps) {
  const [to, setTo] = useState(defaultTo ?? '');
  // The language of the report: the screen's until another is picked.
  const [picked, setPicked] = useState<Locale | null>(null);
  const language = picked ?? locale;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (busyRef.current) return;
    const parsed = parseRecipient(to);
    if (parsed.kind !== 'ok') return setError(t(locale, 'mail.invalidAddress')); // an empty field is not an address either
    busyRef.current = true;
    setBusy(true);
    setError(null);
    void send({ cmd: 'email', batchId, to: parsed.to, locale: language })
      .catch((err: unknown): Result<never> => ({ ok: false, code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) }))
      .then((result) => {
        busyRef.current = false;
        if (!alive.current) {
          if (result.ok) notify(t(locale, 'mail.queued', { to: parsed.to }), 'info');
          return;
        }
        setBusy(false);
        if (result.ok) notify(t(locale, 'mail.queued', { to: parsed.to }), 'info');
        else setError(errorText(locale, result));
      });
  };

  return (
    <form className="bform" onSubmit={submit} noValidate>
      <label className="lbl" htmlFor="mail-to">
        {t(locale, 'prompt.email')}
      </label>
      <div className="inrow">
        <input
          id="mail-to"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={to}
          aria-invalid={error !== null}
          onChange={(ev) => {
            setTo(ev.target.value);
            setError(null);
          }}
        />
        <button type="submit" className="btn" disabled={busy}>
          {t(locale, busy ? 'web.prompt.sending' : 'web.batches.email')}
        </button>
      </div>
      <LanguageSelect value={language} label={t(locale, 'web.lang.label')} onChange={setPicked} />
      {error !== null && (
        <p className="ferr" role="alert" title={error}>
          {error}
        </p>
      )}
    </form>
  );
}
