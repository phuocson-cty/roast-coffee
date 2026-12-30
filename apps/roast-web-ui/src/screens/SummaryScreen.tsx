import { useMemo, useState } from 'react';
import type { BatchSummary, Result } from '@roast/core';
import { secondaryFor, type PillId, type ViewModel } from '@roast/client';
import { t, type MessageKey } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { ChartPanel } from '../components/ChartPanel';
import { ExportLinks } from '../components/ExportLinks';
import { MarkList, type MarkEditing } from '../components/MarkList';
import { SummaryTable } from '../components/SummaryTable';
import { previewEvents } from '../review/markEdit';
import { summaryHeading, timelineLines } from '../review/summaryModel';
import type { ThemeTokens } from '../theme/tokens';

export interface SummaryScreenProps {
  view: ViewModel;
  summary: BatchSummary;
  tokens: ThemeTokens;
  /** No live link to roastd (socket down, or the bridge cannot reach it). */
  offline: boolean;
  onRun(id: PillId): void;
  send(c: Command): Promise<Result<unknown>>;
  /** Back to the roast screen. */
  onBack(): void;
}

/** `MM:SS` and the rest of a timeline line, split at the first space. */
function splitLine(line: string): [string, string] {
  const i = line.indexOf(' ');
  return i < 0 ? [line, ''] : [line.slice(0, i), line.slice(i + 1)];
}

/**
 * The detail of the batch just dropped, opened on demand by the strip's Details button: its figures, its frozen curve, the
 * secondary buttons (e-mail, reference, past), the downloads and a Back button. The mark bar is not here: the roast screen
 * owns it, and the next Charge is pressed there.
 */
export function SummaryScreen({ view, summary, tokens, offline, onRun, send, onBack }: SummaryScreenProps) {
  const { locale, batch } = view;
  const secondary = useMemo(() => secondaryFor({ state: view.state, emailReady: view.email.ready }), [view.state, view.email.ready]);
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const lines = useMemo(() => timelineLines(summary, locale), [summary, locale]);
  const [editing, setEditing] = useState<MarkEditing | null>(null);
  const dryEndC = view.snapshot?.dryEndC ?? null;
  const shown = useMemo(
    () => (editing ? { ...view, events: previewEvents({ events: view.events, samples: view.samples, endT: summary.totalSec }, editing.type, editing.at, dryEndC, false) } : view),
    [view, summary.totalSec, editing, dryEndC],
  );
  const head = batch ? summaryHeading(batch, timeZone) : null;
  const batchId = batch?.id ?? summary.batchId;

  return (
    <>
      <div className="sum">
        <header className="card sum-head">
          <button type="button" className="btn sum-back" onClick={onBack}>
            {t(locale, 'web.sum.back')}
          </button>
          <h2>{t(locale, 'web.sum.title')}</h2>
          <span className="num">{batchId}</span>
          {head && (
            <>
              <span className="sum-meta">{head.lot}</span>
              <span className="sum-meta">{head.operator}</span>
              <span className="num sum-date">{head.date}</span>
            </>
          )}
        </header>
        <div className="sum-side">
          {batch && (
            <MarkList
              key={batch.id}
              locale={locale}
              data={{ meta: batch, samples: view.samples, events: view.events, summary }}
              shown={shown.events}
              editing={editing}
              onEditing={setEditing}
              dryEndC={dryEndC}
              send={send}
              onSaved={() => {}} // the snapshot that follows brings the new figures
            />
          )}
          <SummaryTable summary={summary} meta={batch} locale={locale} />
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
        </div>
        <div className="sum-main">
          <ChartPanel view={shown} activeMark={editing?.type ?? null} tokens={tokens} frozen />
          <div className="actions">
            <div className="secondary">
              {secondary.map((id) => (
                <button key={id} type="button" className={offline ? 'btn off' : 'btn'} data-secondary={id} aria-disabled={offline || undefined} onClick={() => onRun(id)}>
                  <span>{t(locale, `web.pill.${id}` as MessageKey)}</span>
                </button>
              ))}
            </div>
          </div>
          <ExportLinks batchId={batchId} locale={locale} />
          {!view.email.ready && <p className="sum-hint">{t(locale, 'web.sum.mailNotSetup')}</p>}
        </div>
      </div>
      <div className="legend">
        <span className="l-bt">{t(locale, 'web.card.bt')}</span>
        <span className="l-et">{t(locale, 'web.card.et')}</span>
        <span className="l-ror">RoR</span>
        <span className="l-ref">{t(locale, 'web.legend.ref')}</span>
        <span className="l-g">{t(locale, 'web.legend.gas')}</span>
        <span className="l-a">{t(locale, 'web.legend.air')}</span>
      </div>
    </>
  );
}
