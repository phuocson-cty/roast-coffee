import { useEffect, useId, useRef, useState, type Dispatch, type FormEvent, type KeyboardEvent, type SetStateAction } from 'react';
import { flushSync } from 'react-dom';
import { t, type Locale } from '@roast/i18n';
import { NOTE_MAX } from '@roast/protocol/browser';
import { blursAfterSend, noteToSend, textAfterSend } from './noteSubmit';

export interface NoteBoxProps {
  locale: Locale;
  /** A batch is running: the button shows. Otherwise the box stays mounted, unseen. */
  active: boolean;
  /** The link is up. */
  enabled: boolean;
  /** What is typed and not yet sent. The app holds it: it survives Drop (for the next batch), a tab change and Details. */
  text: string;
  onText: Dispatch<SetStateAction<string>>;
  /** Logs the note (the caller sends it; no dialog). Resolves true when it was recorded: only then is the field cleared. */
  onAdd(text: string): Promise<boolean>;
}

/**
 * A note on the running batch: the button in the dock opens the field upward over the chart; Enter or Add logs it. The field
 * is cleared (and closed) only once the note is recorded; a failed send keeps the text so it can be tried again, and a dot
 * on the button says text is waiting. It never opens by itself and never takes focus by itself.
 */
export function NoteBox({ locale, active, enabled, text, onText, onAdd }: NoteBoxProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // Drop or Abort closes it, so it is not found open at the next Charge.
  useEffect(() => {
    if (!active) setOpen(false);
  }, [active]);
  // A press anywhere else closes it (a mark still lands: nothing moves); the text stays.
  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent): void => {
      if (!slot.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPress);
    return () => window.removeEventListener('pointerdown', onPress);
  }, [open]);
  const shown = active && open;
  const canAdd = noteToSend({ text, enabled, busy }) !== null;

  const toggle = (): void => {
    // Drawn before the focus call, inside the tap: a touch keyboard opens only for a focus made by the gesture itself.
    flushSync(() => setOpen(!shown));
    if (!shown) input.current?.focus();
  };

  const close = (): void => {
    setOpen(false);
    button.current?.focus();
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const sent = noteToSend({ text, enabled, busy: busyRef.current });
    if (sent === null) return;
    busyRef.current = true;
    setBusy(true);
    void onAdd(sent)
      .catch(() => false)
      .then((ok) => {
        busyRef.current = false;
        // Also when this box is gone by now: a note that went out must not wait in the field to be sent twice.
        onText((current) => textAfterSend(current, sent, ok));
        if (!alive.current) return;
        setBusy(false);
        if (input.current && blursAfterSend(input.current.value, sent, ok)) {
          input.current.blur();
          setOpen(false);
        }
      });
  };

  // The roast screen's letter shortcuts and its Esc must not fire from this form.
  const onKeyDown = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  return (
    <div ref={slot} className="note-slot" hidden={!active}>
      <button ref={button} type="button" className="btn note-open" aria-label={t(locale, 'prompt.note')} aria-expanded={shown} aria-controls={`${id}-box`} onClick={toggle}>
        <span aria-hidden="true">✎</span>
        <span className="note-word">{t(locale, 'prompt.note')}</span>
        {text.trim() !== '' && <span className="note-dot" aria-hidden="true" />}
      </button>
      <form id={`${id}-box`} className="notebox" hidden={!shown} onSubmit={submit} onKeyDown={onKeyDown}>
        <label className="lbl" htmlFor={id}>
          {t(locale, 'prompt.note')}
        </label>
        <input
          ref={input}
          id={id}
          type="text"
          value={text}
          maxLength={NOTE_MAX}
          disabled={!enabled}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => onText(e.target.value)}
        />
        <button type="submit" className="btn log" disabled={!canAdd}>
          {t(locale, 'web.note.add')}
        </button>
      </form>
    </div>
  );
}
