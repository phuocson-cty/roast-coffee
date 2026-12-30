import { useEffect, useRef, useState } from 'react';
import { fmt } from '@roast/client';
import type { MarkType, Result, RoastEvent } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { closesEditPanel, EDIT_PANEL_ATTR } from '../app/useHotkeys';
import { formatNumber } from '../numfmt';
import { markName, markPoint, sendMark } from '../review/markEdit';
import { RemoveButton, StepButtons } from './MarkControls';

/** The mark just pressed, with its Undo: one press takes it back. */
export function MarkNotice({ locale, batchId, mark, said, enabled, send, onSaid, onError }: {
  locale: Locale;
  batchId: string;
  mark: (RoastEvent & { type: MarkType }) | null;
  /** What the last correction did; it takes the place of the mark. */
  said: string | null;
  enabled: boolean;
  send(c: Command): Promise<Result<unknown>>;
  onSaid(text: string): void;
  onError(text: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const undo = (type: MarkType): void => {
    if (busy) return;
    setBusy(true);
    void sendMark(send, locale, batchId, type, null).then((r) => {
      setBusy(false);
      if (r.ok) onSaid(t(locale, 'web.marks.removed', { mark: markName(locale, type) }));
      else onError(r.error);
    });
  };
  return (
    <div className="mark-notice" role="status">
      <span>{said ?? (mark && t(locale, 'web.marks.recorded', { mark: markName(locale, mark.type), time: fmt.elapsed(mark.t), temp: mark.bt === null ? '—' : `${formatNumber(locale, mark.bt, 1)}°` }))}</span>
      {said === null && mark && (
        <button type="button" className="btn primary" disabled={!enabled || busy} onClick={() => undo(mark.type)}>
          {t(locale, 'web.marks.undo')}
        </button>
      )}
    </div>
  );
}

/**
 * Corrects one mark of the running batch, over the dock: the mark bar under it stays in reach. The screen around it shows the
 * roast as it would be; nothing is recorded before Save.
 */
export function MarkPanel({ locale, batchId, mark, at, bt, limits, enabled, send, onAt, onClose, onSaid }: {
  locale: Locale;
  batchId: string;
  mark: RoastEvent & { type: MarkType };
  at: number;
  bt: number | null;
  limits: { lo: number; hi: number };
  enabled: boolean;
  send(c: Command): Promise<Result<unknown>>;
  onAt(t: number): void;
  onClose(): void;
  onSaid(text: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  // Its Esc is its own wherever the focus is: the roast screen leaves it alone while the panel is there.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!closesEditPanel(e)) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const name = markName(locale, mark.type);
  const commit = (to: number | null): void => {
    if (busy) return;
    if (to === mark.t) return onClose();
    setBusy(true);
    setError(null);
    void sendMark(send, locale, batchId, mark.type, to).then((r) => {
      if (r.ok) {
        const now = r.value.changes.find((c) => c.type === mark.type)?.to;
        onSaid(now ? t(locale, 'web.marks.moved', { mark: name, point: markPoint(locale, now) }) : t(locale, 'web.marks.removed', { mark: name }));
        onClose();
      } else if (alive.current) {
        setBusy(false);
        setError(r.error);
      }
    });
  };

  const title = t(locale, 'web.marks.edit', { mark: name });
  return (
    <section
      className="mark-panel"
      aria-label={title}
      {...{ [EDIT_PANEL_ATTR]: '' }}
      // The letter shortcuts and Enter must not press a mark from inside the panel.
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation();
      }}
    >
      <div className="mark-head">
        <strong>{title}</strong>
        <button type="button" className="mark-close" aria-label={t(locale, 'web.marks.close')} onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="mark-now num">
        <span>{fmt.elapsed(at)}</span> <span className="mark-bt">{bt === null ? '—' : `${formatNumber(locale, bt, 1)}°`}</span>
      </div>
      <StepButtons locale={locale} at={at} limits={limits} onAt={onAt} />
      {error !== null ? (
        <p className="mark-hint mark-err" role="alert">
          {error}
        </p>
      ) : (
        limits.lo <= limits.hi && <p className="mark-hint">{t(locale, 'web.marks.range', { from: fmt.elapsed(limits.lo), to: fmt.elapsed(limits.hi) })}</p>
      )}
      <div className="mark-actions">
        {/* A mark roastd made by itself would come straight back: it can be moved, not taken away. */}
        {mark.source !== 'auto' && <RemoveButton locale={locale} disabled={!enabled || busy} onRemove={() => commit(null)} />}
        <button type="button" className="btn primary" disabled={!enabled || busy} onClick={() => commit(at)}>
          {t(locale, 'web.edit.save')}
        </button>
      </div>
    </section>
  );
}
