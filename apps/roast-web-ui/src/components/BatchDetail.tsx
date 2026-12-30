import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { summarize, type Result } from '@roast/core';
import type { ViewModel } from '@roast/client';
import { t } from '@roast/i18n';
import type { BatchData, Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { detailActions } from '../review/detailActions';
import { afterSave, nextLoad, type Load } from '../review/detailState';
import { createLatest } from '../review/latest';
import { previewEvents } from '../review/markEdit';
import { summaryHeading, timelineLines } from '../review/summaryModel';
import type { ThemeTokens } from '../theme/tokens';
import { BatchChart } from './BatchChart';
import { BatchFields } from './BatchFields';
import { EmailBox } from './EmailBox';
import { ExportLinks } from './ExportLinks';
import { MarkList, type MarkEditing } from './MarkList';
import { SummaryTable } from './SummaryTable';
import { WeightBox } from './WeightBox';

export interface BatchDetailProps {
  batchId: string;
  view: ViewModel;
  /** The gated send of the app (the PIN dialog opens from it for `email`). */
  send(c: Command): Promise<Result<unknown>>;
  notify(text: string, kind: 'info' | 'error'): void;
  tokens: ThemeTokens;
  timeZone: string;
  /** Changes when the screen wants the open batch read again (the roast state moved). */
  refreshTick: number;
  /** A weight or an edit of the batch was saved: the list needs a reload too. */
  onChanged(): void;
  /** Phone: back to the list. */
  onBack(): void;
}

const failed = (err: unknown): Result<never> => ({ ok: false, code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) });

/** `MM:SS` and the rest of a timeline line, split at the first space. */
function splitLine(line: string): [string, string] {
  const i = line.indexOf(' ');
  return i < 0 ? [line, ''] : [line.slice(0, i), line.slice(i + 1)];
}

/** One stored batch: chart, summary, timeline and the actions (weight, e-mail, reference, downloads). */
export function BatchDetail({ batchId, view, send, notify, tokens, timeZone, refreshTick, onChanged, onBack }: BatchDetailProps) {
  const { locale } = view;
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const latest = useRef(createLatest());
  const shownId = useRef<string | null>(null);
  const sendRef = useRef(send);
  sendRef.current = send;
  const localeRef = useRef(locale);
  localeRef.current = locale;

  // `silent`: a refresh of the batch already on screen keeps it there instead of flashing the loading text.
  const read = useCallback((id: string, silent: boolean): void => {
    const token = latest.current.next();
    if (!silent) setLoad({ kind: 'loading' });
    void Promise.resolve()
      .then(() => sendRef.current({ cmd: 'get_batch', batchId: id }))
      .catch(failed)
      .then((result) => {
        if (!latest.current.isCurrent(token)) return; // a newer selection or refresh took over
        // A failed silent refresh keeps what is on screen (and what is typed next to it).
        setLoad((prev) => {
          const next = nextLoad(prev, id, silent, result.ok ? result : { ...result, message: errorText(localeRef.current, result) });
          shownId.current = next.kind === 'ready' ? id : null;
          return next;
        });
      });
  }, []);

  useEffect(() => {
    read(batchId, shownId.current === batchId);
  }, [batchId, refreshTick, view.connected, read]);

  useEffect(() => {
    const l = latest.current;
    return () => void l.next(); // an answer on its way must not set state after the screen is gone
  }, []);

  // The open batch, as the callbacks of earlier renders see it: a weight saved for A while B is open must not touch B's read.
  const openId = useRef(batchId);
  openId.current = batchId;
  const saved = useCallback(
    (savedId: string): void => {
      const todo = afterSave(savedId, openId.current);
      if (todo.refreshDetail) read(savedId, true);
      if (todo.reloadList) onChanged();
    },
    [read, onChanged],
  );

  const [refBusy, setRefBusy] = useState(false);
  const setReference = (id: string | null): void => {
    if (refBusy) return;
    setRefBusy(true);
    void Promise.resolve()
      .then(() => sendRef.current({ cmd: 'set_overlay', batchId: id }))
      .catch(failed)
      .then((result) => {
        setRefBusy(false);
        if (!result.ok) notify(errorText(locale, result), 'error');
        else if (id !== null) notify(t(locale, 'overlay.set', { id }), 'info');
      });
  };

  // The batch of the previous selection can still be in `load` for one render after `batchId` changed: not shown.
  const data = load.kind === 'ready' && load.data.meta.id === batchId ? load.data : null;
  const loading = load.kind === 'loading' || (load.kind === 'ready' && data === null);
  const lines = useMemo(() => (data ? timelineLines(data.summary ?? summarize(data.meta, data.events), locale) : []), [data, locale]);

  // The mark being corrected, for this batch only; the chart shows the batch as it would be saved.
  const [marking, setMarking] = useState<(MarkEditing & { batchId: string }) | null>(null);
  const editing = marking?.batchId === batchId ? marking : null;
  const dryEndC = view.snapshot?.dryEndC ?? null;
  const shownEvents = useMemo(() => {
    if (!data || !editing) return data?.events ?? [];
    return previewEvents({ events: data.events, samples: data.samples, endT: data.events.find((e) => e.type === 'DROP')?.t ?? 0 }, editing.type, editing.at, dryEndC, false);
  }, [data, editing, dryEndC]);

  const head = data ? summaryHeading(data.meta, timeZone) : null;
  const actions = data ? detailActions(data.meta, view.email.ready) : null;
  const isRef = data !== null && view.snapshot?.overlay?.batchId === data.meta.id;

  return (
    <div className="bd">
      <header className="card sum-head bd-head">
        <button type="button" className="btn bd-back" onClick={onBack}>
          ‹ {t(locale, 'web.batches.back')}
        </button>
        <span className="num">{batchId}</span>
        {head && data && (
          <>
            <span className="sum-meta" title={head.lot}>{head.lot}</span>
            <span className="sum-meta">{head.operator}</span>
            <span className="num sum-date">{head.date}</span>
            <span className={`brow-status s-${data.meta.status}`}>{t(locale, `batch.${data.meta.status}`)}</span>
          </>
        )}
      </header>

      {loading && <div className="bd-note card">{t(locale, 'list.loading')}</div>}
      {load.kind === 'error' && !data && (
        <div className="bd-note card" role="alert">
          <span>{load.message}</span>
          <button type="button" className="btn" onClick={() => read(batchId, false)}>
            {t(locale, 'web.batches.retry')}
          </button>
        </div>
      )}

      {data && actions && (
        <>
          <div className="bd-side sum-side">
            {data.meta.status === 'dropped' && (
              <MarkList
                key={batchId}
                locale={locale}
                data={data}
                shown={shownEvents}
                editing={editing}
                onEditing={(e) => setMarking(e && { ...e, batchId })}
                dryEndC={dryEndC}
                send={send}
                onSaved={saved}
              />
            )}
            {data.summary ? (
              <SummaryTable summary={data.summary} meta={data.meta} locale={locale} />
            ) : (
              <div className="card bd-nosum">{t(locale, 'web.batches.noSummary')}</div>
            )}
            <section className="card sum-time" aria-label={t(locale, 'web.sum.timeline')}>
              <div className="lbl">{t(locale, 'web.sum.timeline')}</div>
              {lines.length === 0 ? (
                <p className="sum-none">{t(locale, 'web.sum.noTimeline')}</p>
              ) : (
                <ul>
                  {lines.map((line, i) => {
                    const [time, text] = splitLine(line);
                    return (
                      <li key={i}>
                        <span className="num">{time}</span> {text}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            {/* Species, material and green weight: any batch, any state. Keyed by what is stored, so a saved edit shows as saved. */}
            <section className="card bd-edit" aria-label={t(locale, 'web.edit.title')}>
              <div className="lbl">{t(locale, 'web.edit.title')}</div>
              <BatchFields
                key={`${batchId}:${data.meta.lot}:${data.meta.species ?? ''}:${data.meta.weightKg}`}
                locale={locale}
                batchId={batchId}
                species={data.meta.species ?? null}
                lot={data.meta.lot}
                weightKg={data.meta.weightKg}
                send={send}
                onSaved={saved}
              />
            </section>
          </div>
          <div className="bd-main">
            <BatchChart samples={data.samples} events={shownEvents} activeMark={editing?.type ?? null} locale={locale} tokens={tokens} channels={view.channels} />
            <div className="bd-actions">
              {data.meta.status === 'roasting' && <p className="card bact bact-hint">{t(locale, 'web.batches.roastingHint')}</p>}
              {actions.weight && (
                <div className="card bact">
                  <WeightBox key={`${batchId}:${data.meta.roastedKg}`} batchId={batchId} roastedKg={data.meta.roastedKg} locale={locale} send={send} onSaved={saved} />
                </div>
              )}
              {actions.email === 'form' && (
                <div className="card bact">
                  <EmailBox key={batchId} batchId={batchId} defaultTo={view.email.defaultTo} locale={locale} send={send} notify={notify} />
                </div>
              )}
              {actions.email === 'hint' && (
                <div className="card bact">
                  <div className="lbl">{t(locale, 'prompt.email')}</div>
                  <p className="sum-hint">{t(locale, 'web.sum.mailNotSetup')}</p>
                </div>
              )}
              {actions.reference && (
                <div className="card bact bact-ref">
                  <button type="button" className={isRef ? 'btn stop' : 'btn'} disabled={refBusy} onClick={() => setReference(isRef ? null : batchId)}>
                    {t(locale, isRef ? 'web.batches.clearRef' : 'web.batches.useRef')}
                  </button>
                  <p className="sum-hint">
                    {isRef && <strong>{t(locale, 'web.batches.refCurrent')} </strong>}
                    {t(locale, 'web.batches.refShared')}
                  </p>
                </div>
              )}
              {actions.export && (
                <div className="card bact bact-exp">
                  <ExportLinks batchId={batchId} locale={locale} />
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
