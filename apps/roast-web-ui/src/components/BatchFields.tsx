import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { SPECIES, type Result, type Species } from '@roast/core';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { LOT_MAX, type Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { useDiscardWarning } from '../app/useDiscardWarning';
import { draftOf, saveBatchFields, type BatchFieldsDraft, type BatchFieldsValue } from '../review/batchEdit';
import { fieldsDirty, warnsOnDiscard } from '../review/discard';

export interface BatchFieldsProps {
  locale: Locale;
  batchId: string;
  /** What the batch has now. */
  species: Species | null;
  lot: string;
  /** The GREEN weight (what went into the roaster). The roasted weight is `WeightBox`. */
  weightKg: number;
  /** The app's send; the one command this form sends is `update_batch`. */
  send(c: Command): Promise<Result<unknown>>;
  /** Something was saved: the caller refreshes the detail and the list (and closes the form). */
  onSaved(batchId: string): void;
  /** Cancel and Esc, and a Save with nothing changed. Without it there is no Cancel button and Esc does nothing. */
  onCancel?(): void;
  /** The form went away with unsaved typing in it (or its save failed after it had gone). */
  onDiscard?(batchId: string): void;
  /** True when the caller closed the form because the operator asked it to: nothing to warn about. */
  closed?(): boolean;
}

const SPECIES_LABEL: Record<Species, MessageKey> = {
  robusta: 'web.species.robusta',
  arabica: 'web.species.arabica',
  liberica: 'web.species.liberica',
};

/**
 * The fields an operator corrects after the roast: species, the material detail and the green weight. Save sends `update_batch`
 * with only what changed; roastd keeps who changed what and when. A refusal stays on the form, in roastd's words.
 * "Changed" is measured from what the form opened with, so a Save never puts back what another device changed meanwhile.
 */
export function BatchFields({ locale, batchId, species, lot, weightKg, send, onSaved, onCancel, onDiscard, closed }: BatchFieldsProps) {
  const id = useId();
  const [opened] = useState<BatchFieldsValue>(() => ({ species, lot, weightKg }));
  const [draft, setDraft] = useState<BatchFieldsDraft>(() => draftOf(locale, opened));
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
  useDiscardWarning(() => ({ dirty: fieldsDirty(draft, opened), saving: busyRef.current, closed: closed?.() ?? false }), discarded);

  const set = (patch: Partial<BatchFieldsDraft>): void => {
    setDraft((d) => ({ ...d, ...patch }));
    setError(null);
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    void saveBatchFields(send, batchId, draft, opened, {
      lotRequired: t(locale, 'flow.lotRequired'),
      invalidNumber: t(locale, 'prompt.invalidNumber'),
      failed: (r) => errorText(locale, r),
    }).then((saved) => {
      busyRef.current = false;
      if (saved.ok) {
        if (saved.changed) onSaved(batchId); // the caller checks that this batch is still the open one
        else onCancel?.(); // nothing to save: just close
      }
      if (!alive.current) {
        if (!saved.ok && warnsOnDiscard({ dirty: true, saving: false, closed: closed?.() ?? false })) discarded();
        return;
      }
      setBusy(false);
      if (!saved.ok) setError(saved.error);
    });
  };

  // The roast screen's letter shortcuts and its Esc must not fire from this form (Esc there dismisses the summary).
  const onKeyDown = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.key === 'Escape' && onCancel) {
      e.preventDefault();
      onCancel();
    }
  };

  const choices: Array<{ key: string; value: Species | null; label: string }> = [
    ...SPECIES.map((s) => ({ key: s, value: s as Species | null, label: t(locale, SPECIES_LABEL[s]) })),
    { key: 'none', value: null, label: t(locale, 'web.species.none') },
  ];

  return (
    <form className="bfields" onSubmit={submit} onKeyDown={onKeyDown} noValidate>
      <div className="bfields-group" role="group" aria-label={t(locale, 'web.next.species')}>
        <div className="lbl">{t(locale, 'web.next.species')}</div>
        <div className="bfields-species">
          {choices.map((c) => {
            const selected = draft.species === c.value;
            return (
              <button
                key={c.key}
                type="button"
                className={`next-species${selected ? ' on' : ''}`}
                aria-pressed={selected}
                // Tapping the chosen species again clears it, like the next-batch card.
                onClick={() => set({ species: selected ? null : c.value })}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="bfields-row">
        <div className="bfields-group bfields-lot">
          <label className="lbl" htmlFor={`${id}-lot`}>
            {t(locale, 'web.next.material')}
          </label>
          <input
            id={`${id}-lot`}
            type="text"
            value={draft.lot}
            maxLength={LOT_MAX}
            placeholder={t(locale, 'web.next.materialHint')}
            autoComplete="off"
            autoCapitalize="off"
            aria-invalid={error !== null && draft.lot.trim() === ''}
            onChange={(e) => set({ lot: e.target.value })}
          />
        </div>
        <div className="bfields-group bfields-kg">
          <label className="lbl" htmlFor={`${id}-kg`}>
            {t(locale, 'web.edit.weight')}
          </label>
          <input
            id={`${id}-kg`}
            type="text"
            inputMode="decimal"
            value={draft.weight}
            maxLength={8}
            autoComplete="off"
            onChange={(e) => set({ weight: e.target.value })}
          />
        </div>
      </div>
      {error !== null && (
        <p className="bfields-err" role="alert">
          {error}
        </p>
      )}
      <div className="bfields-actions">
        <button type="submit" className="btn primary" disabled={busy}>
          {t(locale, 'web.edit.save')}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {t(locale, 'web.edit.cancel')}
          </button>
        )}
      </div>
    </form>
  );
}
