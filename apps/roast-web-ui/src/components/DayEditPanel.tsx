import { useEffect, useMemo, useState } from 'react';
import { fmt } from '@roast/client';
import { curveAt, type Result } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { BatchData, ChannelInfo, Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { editLimits, saveDayEdit, type DayEdit } from '../review/dayReview';
import { markPoint } from '../review/markEdit';
import type { ThemeTokens } from '../theme/tokens';
import { BatchChart } from './BatchChart';
import { RemoveButton, StepButtons } from './MarkControls';

export interface DayEditPanelProps {
  batchId: string;
  what: DayEdit;
  /** `Sửa FC mẻ 2`. */
  title: string;
  locale: Locale;
  tokens: ThemeTokens;
  channels: ChannelInfo[];
  send(c: Command): Promise<Result<unknown>>;
  onSaved(): void;
  onClose(): void;
}

/** One moment of one batch, moved along its curve: nothing is recorded before Save. */
export function DayEditPanel({ batchId, what, title, locale, tokens, channels, send, onSaved, onClose }: DayEditPanelProps) {
  const [data, setData] = useState<BatchData | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Made anew for each batch and moment (its `key`), so it is read once.
  useEffect(() => {
    let alive = true;
    void send({ cmd: 'get_batch', batchId }).then((r) => {
      if (!alive) return;
      if (!r.ok) return setError(errorText(locale, r));
      const batch = r.value as BatchData;
      const { hi } = editLimits(batch.events, batch.samples, what);
      setData(batch);
      setAt(batch.events.find((e) => e.type === what)?.t ?? hi);
    });
    return () => void (alive = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const own = data?.events.find((e) => e.type === what);
  const shown = useMemo(() => {
    if (!data) return [];
    const point = { type: what, t: at, ...curveAt(data.samples, at), source: '' };
    return [...data.events.filter((e) => e.type !== what), point];
  }, [data, what, at]);
  const limits = data ? editLimits(data.events, data.samples, what) : null;
  const room = limits !== null && limits.hi >= limits.lo;

  const save = (to: number | null): void => {
    setBusy(true);
    setError(null);
    void saveDayEdit(send, locale, batchId, what, to).then((failure) => {
      setBusy(false);
      if (failure !== null) return setError(failure);
      onSaved();
    });
  };

  return (
    <section className="card review-edit" aria-label={title}>
      <div className="review-edit-head">
        <strong>{title}</strong>
        {data && room && <span className="num">{markPoint(locale, { t: at, bt: curveAt(data.samples, at).bt })}</span>}
      </div>
      {data && <BatchChart samples={data.samples} events={shown} activeMark={what === 'FC' ? 'FC' : null} locale={locale} tokens={tokens} channels={channels} />}
      {limits && room && (
        <>
          <input type="range" aria-label={t(locale, 'web.marks.slider')} aria-valuetext={fmt.elapsed(at)} min={limits.lo} max={limits.hi} value={at} onChange={(e) => setAt(Number(e.target.value))} />
          <StepButtons locale={locale} at={at} limits={limits} onAt={setAt} />
        </>
      )}
      {(error !== null || (data && !room)) && (
        <p className="mark-hint mark-err" role="alert">
          {error ?? t(locale, 'web.err.markRange')}
        </p>
      )}
      <div className="mark-actions">
        <button type="button" className="btn" onClick={onClose}>
          {t(locale, 'web.edit.cancel')}
        </button>
        {what === 'FC' && own && <RemoveButton locale={locale} disabled={busy} label={t(locale, 'web.review.unknown')} onRemove={() => save(null)} />}
        <button type="button" className="btn primary" disabled={busy || !room} onClick={() => (own?.t === at ? onClose() : save(at))}>
          {t(locale, 'web.edit.save')}
        </button>
      </div>
    </section>
  );
}
