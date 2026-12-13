import { useEffect, useMemo, useRef, useState } from 'react';
import type { BatchMeta, BatchSummary, Result } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { closesEditPanel, countsAsDismiss, EDIT_PANEL_ATTR, ESCAPE_OWNERS } from '../app/useHotkeys';
import { lastBatchLine, shortBatchId, splitReading } from '../review/lastBatchLine';
import { BatchFields } from './BatchFields';
import { WeightBox } from './WeightBox';

/** How long after an Esc the strip going away counts as that Esc's doing; a dismiss that never happened must not hide a later warning. */
const DISMISS_MS = 3000;

export interface LastBatchStripProps {
  locale: Locale;
  summary: BatchSummary;
  /** The batch just dropped; its saved roasted weight shows in the field. */
  batch: BatchMeta | null;
  /** The app's gated send: the roasted weight and the edit of the batch are the only commands this strip sends. */
  send(c: Command): Promise<Result<unknown>>;
  onDetails(): void;
  /** A Charge (or the Details screen, or a tab) took the strip away with unsaved typing in it. */
  onDiscard?(batchId: string): void;
}

/**
 * After Drop the roast screen stays and this strip takes the place of the phase bar (same height, so nothing moves): the
 * batch id, its figures, the roasted-weight field, the button that opens the full summary and the button that edits the
 * batch (species, material, green weight). Nothing here opens by itself. The edit form is too tall for the strip, so it
 * hangs under it over the chart, out of the layout: it moves nothing and never reaches the mark bar (the grid of the roast
 * screen holds it between the two, and it scrolls inside).
 */
export function LastBatchStrip({ locale, summary, batch, send, onDetails, onDiscard }: LastBatchStripProps) {
  const line = useMemo(() => lastBatchLine(summary, locale), [summary, locale]);
  // The batch being edited, not a flag: a new batch's strip never opens with the last one's form.
  const [editing, setEditing] = useState<string | null>(null);
  const open = batch !== null && editing === batch.id;
  const editBtn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Pressing Edit asked for the form: focus goes to its first field (chips elsewhere never take focus). Closing it hands focus back to the button.
  useEffect(() => {
    if (!open) return;
    // On a screen so short that the roast screen scrolls, bring the whole panel above the fold first.
    panel.current?.scrollIntoView({ block: 'nearest' });
    panel.current?.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
  }, [open]);
  // The operator closed the panel (Cancel, Esc, the Edit button, a save): no warning about what was typed in it.
  const closedRef = useRef(false);
  const closeEdit = (): void => {
    closedRef.current = true;
    setEditing(null);
    editBtn.current?.focus();
  };
  // While the panel is open its Esc is the panel's wherever focus is (on BODY after a click on an empty area too). Inside the
  // form the form's own handler takes it first and stops it, so this only sees Esc from outside the form.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!closesEditPanel(e)) return;
      e.preventDefault();
      closeEdit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- closeEdit only touches a state setter and a ref
  }, [open]);
  // With the panel closed, Esc (or x) dismisses the summary and takes the strip with it: the operator's own doing, no warning.
  const dismissedAt = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    if (open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (countsAsDismiss(e, document.querySelector(ESCAPE_OWNERS) !== null)) dismissedAt.current = performance.now();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  // The strip gives its figures up as it gets narrower, least important first: the temperatures, the loss, Drop, FC; the total stays.
  const figures: Array<[string, string, string]> = [
    [t(locale, 'summary.total'), line.total, 'total'],
    [t(locale, 'summary.fc'), line.fc, 'fc'],
    [t(locale, 'summary.drop'), line.drop, 'drop'],
  ];
  if (line.loss !== null) figures.push([t(locale, 'summary.weightLoss'), line.loss, 'loss']);

  return (
    <>
    <section className="laststrip card" aria-label={t(locale, 'web.last.title')}>
      <span className="laststrip-id num" title={summary.batchId}>
        <span className="laststrip-id-long">{summary.batchId}</span>
        <span className="laststrip-id-short">
          {shortBatchId(summary.batchId)}
        </span>
      </span>
      <span className="laststrip-figs">
        {figures.map(([label, value, kind]) => {
          const { time, temp } = splitReading(value);
          return (
            <span key={label} className={kind === 'total' ? 'laststrip-fig' : `laststrip-fig laststrip-fig-more laststrip-fig-${kind}`}>
              <small>{label}</small>{' '}
              <span className="num">
                {time}
                {temp !== null && <span className="laststrip-temp"> {temp}</span>}
              </span>
            </span>
          );
        })}
      </span>
      {/* Keyed by batch: a new batch starts with its own field, not the last one's typing. */}
      <WeightBox key={summary.batchId} batchId={summary.batchId} roastedKg={batch?.roastedKg ?? null} locale={locale} send={send} onSaved={() => {}} onDiscard={onDiscard} closed={() => performance.now() - dismissedAt.current < DISMISS_MS} />
      {batch && (
        <button
          ref={editBtn}
          type="button"
          className="btn laststrip-details laststrip-editbtn"
          aria-expanded={open}
          onClick={() => {
            closedRef.current = open;
            setEditing(open ? null : batch.id);
          }}
        >
          {t(locale, 'web.edit.open')}
        </button>
      )}
      <button type="button" className="btn laststrip-details" onClick={onDetails}>
        {t(locale, 'web.last.details')}
      </button>
    </section>
      {open && batch && (
        <div ref={panel} className="laststrip-edit card" role="group" aria-label={t(locale, 'web.edit.title')} {...{ [EDIT_PANEL_ATTR]: '' }}>
          <BatchFields
            key={batch.id}
            locale={locale}
            batchId={batch.id}
            species={batch.species ?? null}
            lot={batch.lot}
            weightKg={batch.weightKg}
            send={send}
            onSaved={closeEdit}
            onCancel={closeEdit}
            onDiscard={onDiscard}
            closed={() => closedRef.current}
          />
        </div>
      )}
    </>
  );
}
