import { useEffect, useRef, useState } from 'react';
import { fmt } from '@roast/client';
import { dryEndCrossing, MARK_TYPES, markLimits, phaseSpans, type MarkType, type Result, type RoastEvent } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { BatchData, Command, SetMarkResult } from '@roast/protocol/browser';
import { changeLines, markName, markPoint, sendMark } from '../review/markEdit';
import { formatNumber } from '../numfmt';
import { RemoveButton, StepButtons } from './MarkControls';

export interface MarkEditing {
  type: MarkType;
  at: number;
}

export interface MarkListProps {
  locale: Locale;
  data: BatchData;
  /** The marks as they would be saved (`previewEvents`); the batch's own while nothing is edited. */
  shown: RoastEvent[];
  editing: MarkEditing | null;
  onEditing(e: MarkEditing | null): void;
  dryEndC: number | null;
  send(c: Command): Promise<Result<unknown>>;
  /** Something was saved: the caller reads the batch again. */
  onSaved(batchId: string): void;
}

const development = (events: RoastEvent[], endT: number) => phaseSpans(events, endT).development;

/** The marks of a finished batch, each to correct or add. The chart beside it follows; nothing is recorded before Save. */
export function MarkList({ locale, data, shown, editing, onEditing, dryEndC, send, onSaved }: MarkListProps) {
  const batchId = data.meta.id;
  const { events, samples } = data;
  const endT = events.find((e) => e.type === 'DROP')?.t ?? 0;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SetMarkResult | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const of = (list: RoastEvent[], type: MarkType) => list.find((e) => e.type === type);
  const edit = (next: MarkEditing | null): void => {
    setError(null);
    onEditing(next);
  };
  const open = (type: MarkType): void => {
    const own = of(events, type);
    const { lo, hi } = markLimits({ events, endT }, type);
    const crossing = type === 'DRY_END' ? dryEndCrossing(events, samples, dryEndC ?? Infinity) : null;
    setSaved(null);
    edit({ type, at: own?.t ?? (crossing !== null && crossing >= lo && crossing <= hi ? crossing : Math.round((lo + hi) / 2)) });
  };
  const commit = (type: MarkType, at: number | null): void => {
    if (busy) return;
    if (at !== null && of(events, type)?.t === at) return edit(null);
    setBusy(true);
    setError(null);
    void sendMark(send, locale, batchId, type, at).then((r) => {
      if (r.ok) onSaved(batchId); // also when another batch is open by now: the list shows this one's figures
      if (!alive.current) return;
      setBusy(false);
      if (!r.ok) return setError(r.error);
      setSaved(r.value);
      onEditing(null);
    });
  };

  const before = development(events, endT);
  const after = development(shown, endT);
  const seconds = (s: typeof before): string => (s ? fmt.elapsed(s.seconds) : '—');
  const share = (s: typeof before): string => (s ? `${formatNumber(locale, s.pct, 1)}%` : '—');
  const figures = [
    [t(locale, 'web.phase.development'), seconds(after), seconds(before)],
    [t(locale, 'web.card.dtr'), share(after), share(before)],
  ] as const;

  return (
    <section className="card mark-list" aria-label={t(locale, 'web.marks.title')}>
      <div className="lbl">{t(locale, 'web.marks.title')}</div>
      {MARK_TYPES.map((type) => {
        const own = of(events, type);
        const now = of(shown, type);
        const name = markName(locale, type);
        const isOpen = editing?.type === type;
        const limits = markLimits({ events, endT }, type);
        // Second Crack needs a First Crack, and a mark needs room between its neighbours.
        const can = own !== undefined || (limits.lo <= limits.hi && (type !== 'SC' || of(events, 'FC') !== undefined));
        return (
          <div key={type} className="mark-row" data-mark={type}>
            <div className="mark-line">
              <strong>{name}</strong>
              <span className="num">{now ? markPoint(locale, now) : t(locale, 'web.marks.none')}</span>
              {!isOpen && now && !own ? (
                <span className="mark-hint">{t(locale, 'web.marks.autofill')}</span>
              ) : (
                !isOpen &&
                can && (
                  <button type="button" className="btn" disabled={busy} aria-label={t(locale, own ? 'web.marks.edit' : 'web.marks.add', { mark: name })} onClick={() => open(type)}>
                    {t(locale, own ? 'web.edit.open' : 'web.marks.addShort')}
                  </button>
                )
              )}
            </div>
            {isOpen && (
              <div className="mark-edit">
                <input
                  type="range"
                  aria-label={t(locale, 'web.marks.slider')}
                  aria-valuetext={fmt.elapsed(editing.at)}
                  min={limits.lo}
                  max={limits.hi}
                  value={editing.at}
                  onChange={(e) => onEditing({ type, at: Number(e.target.value) })}
                />
                <StepButtons locale={locale} at={editing.at} limits={limits} onAt={(at) => onEditing({ type, at })} />
                <div className="mark-figs">
                  {figures.map(([label, next, old]) => (
                    <div key={label}>
                      <span className="mark-hint">{label}</span>
                      <span className="num">{next}</span>
                      {next !== old && <span className="mark-hint">{t(locale, 'web.marks.current', { value: old })}</span>}
                    </div>
                  ))}
                </div>
                <p className={error === null ? 'mark-hint' : 'mark-hint mark-err'} role={error === null ? undefined : 'alert'}>
                  {error ?? t(locale, 'web.marks.hint')}
                </p>
                <div className="mark-actions">
                  <button type="button" className="btn" onClick={() => edit(null)}>
                    {t(locale, 'web.edit.cancel')}
                  </button>
                  {own && <RemoveButton locale={locale} disabled={busy} onRemove={() => commit(type, null)} />}
                  <button type="button" className="btn primary" disabled={busy} onClick={() => commit(type, editing.at)}>
                    {t(locale, 'web.edit.save')}
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {saved && saved.changes.length > 0 && (
        <div className="mark-saved" role="status">
          <strong>{t(locale, 'web.marks.saved', { name: saved.by })}</strong>
          {changeLines(locale, saved.changes).map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      )}
    </section>
  );
}
