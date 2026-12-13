import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Result } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { useDiscardWarning } from '../app/useDiscardWarning';
import { warnsOnDiscard } from '../review/discard';
import { formatKgInput, parseKg, nothingToSave, saveWeight, weightDirty } from '../review/weightInput';

export interface WeightBoxProps {
  batchId: string;
  /** The weight saved so far, shown in the field. */
  roastedKg: number | null;
  locale: Locale;
  send(c: Command): Promise<Result<unknown>>;
  /** The weight was saved: the caller refreshes the detail and the list. */
  onSaved(batchId: string): void;
  /** The field went away with an unsaved weight in it (or its save failed after it had gone). */
  onDiscard?(batchId: string): void;
  /** True when the operator dismissed the screen the field is on: nothing to warn about. */
  closed?(): boolean;
}

/** The roasted weight of a finished batch: typed in kg (decimal comma or point), saved with `set_roasted_weight`. */
export function WeightBox({ batchId, roastedKg, locale, send, onSaved, onDiscard, closed }: WeightBoxProps) {
  const [text, setText] = useState(formatKgInput(locale, roastedKg));
  // What the field opened with, then what was last saved from it.
  const saved = useRef(text);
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

  const discarded = (): void => onDiscard?.(batchId);
  useDiscardWarning(() => ({ dirty: weightDirty(text, saved.current), saving: busyRef.current, closed: closed?.() ?? false }), discarded);

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (busyRef.current || nothingToSave(text, saved.current)) return;
    if (parseKg(text) === null) return setError(t(locale, 'prompt.invalidNumber'));
    busyRef.current = true;
    setBusy(true);
    setError(null);
    void saveWeight(send, batchId, text, t(locale, 'prompt.invalidNumber'), saved.current).then((result) => {
      busyRef.current = false;
      if (result.ok) {
        saved.current = text;
        onSaved(batchId); // the caller checks that this batch is still the open one
      }
      if (!alive.current) {
        if (!result.ok && warnsOnDiscard({ dirty: true, saving: false, closed: closed?.() ?? false })) discarded();
        return;
      }
      setBusy(false);
      if (!result.ok) setError(result.error);
    });
  };

  return (
    <form className="bform" onSubmit={submit} noValidate>
      <label className="lbl" htmlFor="weight-kg">
        {t(locale, 'web.batches.weight')}
      </label>
      <div className="inrow">
        <input
          id="weight-kg"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="kg"
          aria-label={t(locale, 'web.batches.weight')}
          value={text}
          aria-invalid={error !== null}
          onChange={(ev) => {
            setText(ev.target.value);
            setError(null);
          }}
        />
        <button type="submit" className="btn" disabled={busy}>
          <span className="wb-long">{t(locale, 'web.batches.setWeight')}</span>
          <span className="wb-short">{t(locale, 'web.edit.save')}</span>
        </button>
      </div>
      {error !== null && (
        <p className="ferr" role="alert" title={error}>
          {error}
        </p>
      )}
    </form>
  );
}
