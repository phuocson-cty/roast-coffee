import { useEffect, useRef, useState } from 'react';
import { fmt } from '@roast/client';
import type { MarkType, Result, RoastEvent } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { closesEditPanel, EDIT_PANEL_ATTR } from '../app/useHotkeys';
import { formatNumber } from '../numfmt';
import { markName, markPoint, sendMark } from '../review/markEdit';
import { RemoveButton, StepButtons } from './MarkControls';

/**
 * Corrects one mark of the running batch, in the place of the dock: it opens by itself when a mark is pressed and goes away
 * after `EDIT_SEC`. The screen around it shows the roast as it would be; nothing is recorded before Save.
 */
export function MarkPanel({ locale, batchId, mark, at, bt, limits, enabled, fresh, ownsEscape, send, onAt, onClose, onSaid, onError }: {
  locale: Locale;
  batchId: string;
  mark: RoastEvent & { type: MarkType };
  at: number;
  bt: number | null;
  limits: { lo: number; hi: number };
  enabled: boolean;
  /** The mark was pressed a moment ago: one press takes it back. Later that needs a second press. */
  fresh: boolean;
  /** False while Drop or Abort waits for its second press: Esc is then theirs. */
  ownsEscape: boolean;
  send(c: Command): Promise<Result<unknown>>;
  onAt(t: number): void;
  onClose(): void;
  onSaid(text: string): void;
  onError(text: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  // Its Esc is its own wherever the focus is: the roast screen leaves it alone while the panel is there.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!ownsEscape) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!closesEditPanel(e)) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ownsEscape]);

  const name = markName(locale, mark.type);
  const commit = (to: number | null): void => {
    if (busy) return;
    if (to === mark.t) return onClose();
    setBusy(true);
    void sendMark(send, locale, batchId, mark.type, to).then((r) => {
      if (r.ok) {
        const now = r.value.changes.find((c) => c.type === mark.type)?.to;
        onSaid(now ? t(locale, 'web.marks.moved', { mark: name, point: markPoint(locale, now) }) : t(locale, 'web.marks.removed', { mark: name }));
        onClose();
      } else {
        onError(r.error);
        if (alive.current) setBusy(false);
      }
    });
  };

  const title = t(locale, 'web.marks.edit', { mark: name });
  return (
    <section
      className="mark-panel"
      aria-label={title}
      {...(ownsEscape && { [EDIT_PANEL_ATTR]: '' })}
      // The letter shortcuts and Enter must not press a mark from inside the panel.
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation();
      }}
    >
      <div className="mark-now num">
        <span>
          {name} {fmt.elapsed(at)}
        </span>{' '}
        <span className="mark-bt">{bt === null ? '—' : `${formatNumber(locale, bt, 1)}°`}</span>
      </div>
      <button type="button" className="mark-close" aria-label={t(locale, 'web.marks.close')} onClick={onClose}>
        ✕
      </button>
      <StepButtons locale={locale} at={at} limits={limits} onAt={onAt} />
      <div className="mark-actions">
        {/* A mark roastd made by itself would come straight back: it can be moved, not taken away. */}
        {mark.source !== 'auto' &&
          (fresh ? (
            <button type="button" className="btn" disabled={!enabled || busy} onClick={() => commit(null)}>
              {t(locale, 'web.marks.undo')}
            </button>
          ) : (
            <RemoveButton locale={locale} disabled={!enabled || busy} onRemove={() => commit(null)} />
          ))}
        <button type="button" className="btn primary" disabled={!enabled || busy} onClick={() => commit(at)}>
          {t(locale, 'web.edit.save')}
        </button>
      </div>
    </section>
  );
}
