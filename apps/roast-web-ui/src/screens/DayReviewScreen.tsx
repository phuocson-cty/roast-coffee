import { useEffect, useRef, useState } from 'react';
import { fmt, parseRecipient, type ViewModel } from '@roast/client';
import { daySummary, numberOfDay, type Result } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { BatchListItem, Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { DayEditPanel } from '../components/DayEditPanel';
import { kgText } from '../components/PlanRow';
import { formatNumber } from '../numfmt';
import { MISSING, pct } from '../review/batchRow';
import { dayLabel } from '../review/dayLabel';
import type { DayEdit } from '../review/dayReview';
import { markPoint } from '../review/markEdit';
import { formatKgInput, saveWeight } from '../review/weightInput';
import type { ThemeTokens } from '../theme/tokens';

export interface DayReviewScreenProps {
  view: ViewModel;
  /** The batches of the day in the order they were roasted; null while they are read. */
  batches: BatchListItem[] | null;
  tokens: ThemeTokens;
  /** The gated send: the day report asks for the PIN first. */
  send(c: Command): Promise<Result<unknown>>;
  notify(text: string, kind: 'info' | 'error'): void;
  /** Something was saved: the batches are read again. */
  onChanged(): void;
  backLabel: string;
  onBack(): void;
  /** Done with the day. */
  onDone(): void;
}

const time = (ms: number): string => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
const isoDay = (ms: number): string => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

/** The whole roast day on one page: what is missing, what looks wrong, and one report for all of it. */
export function DayReviewScreen({ view, batches, tokens, send, notify, onChanged, backLabel, onBack, onDone }: DayReviewScreenProps) {
  const { locale } = view;
  const [editing, setEditing] = useState<{ id: string; what: DayEdit } | null>(null);
  const [to, setTo] = useState(view.email.defaultTo ?? '');
  const [busy, setBusy] = useState(false);
  const list = batches ?? [];
  const s = daySummary(list);
  const day = list[0] ? dayLabel(isoDay(list[0].chargeAt)) : '';
  const check = [
    ...(s.noFc.length > 0 ? [t(locale, 'web.review.checkFc', { list: s.noFc.map(numberOfDay).join(', ') })] : []),
    ...(s.noWeight.length > 0 ? [t(locale, 'web.review.checkKg', { n: s.noWeight.length })] : []),
  ];

  const sendReport = (): void => {
    const parsed = parseRecipient(to);
    if (parsed.kind !== 'ok') return notify(t(locale, 'mail.invalidAddress'), 'error');
    setBusy(true);
    void send({ cmd: 'email_day', batchIds: list.map((b) => b.id), to: parsed.to, locale }).then((r) => {
      setBusy(false);
      if (!r.ok) return notify(errorText(locale, r), 'error');
      notify(t(locale, 'mail.queued', { to: parsed.to }), 'info');
      onDone();
    });
  };

  return (
    <div className="review">
      <header className="review-head">
        <h1>{t(locale, 'web.review.title', { day })}</h1>
        <button type="button" className="btn" onClick={onBack}>
          {backLabel}
        </button>
      </header>
      {batches !== null && list.length === 0 ? (
        <p className="card review-none">{t(locale, 'web.review.none')}</p>
      ) : (
        <>
          <section className="card review-sum">
            <span>
              <strong className="num">{s.good}</strong> {t(locale, 'web.review.good')}
              {s.bad > 0 && `, ${s.bad} ${t(locale, 'web.review.bad')}`}
            </span>
            <span>
              <strong className="num">{formatNumber(locale, s.kgIn, Number.isInteger(s.kgIn) ? 0 : 1)}</strong> {t(locale, 'web.review.kgIn')}
            </span>
            <span className="review-check">
              {check.length === 0 ? (
                t(locale, 'web.review.complete')
              ) : (
                <>
                  {t(locale, 'web.review.check')} <b>{check.join(' · ')}</b>
                </>
              )}
            </span>
          </section>
          <div className="card review-rows" role="table">
            <div className="review-row review-cols" role="row">
              {(['batch', 'coffee', 'in', 'time'] as const).map((k) => (
                <span key={k} role="columnheader">
                  {t(locale, `web.review.${k}`)}
                </span>
              ))}
              <span role="columnheader">FC</span>
              <span role="columnheader">{t(locale, 'web.review.out')}</span>
              <span role="columnheader">{t(locale, 'web.batches.kgOut')}</span>
              <span role="columnheader">{t(locale, 'web.review.loss')}</span>
            </div>
            {list.map((b, i) => {
              const n = numberOfDay(b.id);
              const open = editing?.id === b.id ? editing : null;
              const edit = (what: DayEdit) => () => setEditing(open?.what === what ? null : { id: b.id, what });
              const { summary } = b;
              return (
                <div key={b.id} className="review-batch">
                  <div className="review-row" role="row">
                    <span role="cell" className="num">
                      {n}
                    </span>
                    <span role="cell" className="review-name">
                      <b>{b.lot}</b> <span className="mark-hint">{kgText(locale, b.weightKg)}</span>
                      {i === 0 && b.status === 'dropped' && <span className="mark-hint review-first">{t(locale, 'web.review.first')}</span>}
                    </span>
                    <span role="cell" className="num">
                      {time(b.chargeAt)}
                    </span>
                    {b.status === 'aborted' ? (
                      <b role="cell" className="review-bad">
                        {t(locale, 'web.review.badRow')}
                      </b>
                    ) : (
                      <>
                        <span role="cell" className="num">
                          {summary ? fmt.elapsed(summary.totalSec) : MISSING}
                        </span>
                        <span role="cell">
                          <button type="button" className={summary?.fc ? 'btn num' : 'btn review-unknown'} aria-expanded={open?.what === 'FC'} aria-label={t(locale, 'web.review.editFc', { n })} onClick={edit('FC')}>
                            {summary?.fc ? markPoint(locale, summary.fc) : t(locale, 'web.review.unknown')}
                          </button>
                        </span>
                        <span role="cell">
                          <button type="button" className="btn num" aria-expanded={open?.what === 'DROP'} aria-label={t(locale, 'web.review.editOut', { n })} onClick={edit('DROP')}>
                            {summary?.dropBt == null ? MISSING : `${formatNumber(locale, summary.dropBt, 1)}°`}
                          </button>
                        </span>
                        <span role="cell">
                          <KgField key={`${b.id}:${b.roastedKg}`} batchId={b.id} kg={b.roastedKg} label={t(locale, 'web.review.kgOf', { n })} locale={locale} send={send} notify={notify} onSaved={onChanged} />
                        </span>
                        <span role="cell" className="num">
                          {b.roastedKg === null ? MISSING : pct(locale, summary?.weightLossPct ?? null)}
                        </span>
                      </>
                    )}
                  </div>
                  {open && (
                    <DayEditPanel
                      key={`${open.id}:${open.what}`}
                      batchId={b.id}
                      what={open.what}
                      title={t(locale, open.what === 'FC' ? 'web.review.editFc' : 'web.review.editOut', { n })}
                      locale={locale}
                      tokens={tokens}
                      channels={view.channels}
                      send={send}
                      onSaved={() => {
                        setEditing(null);
                        onChanged();
                      }}
                      onClose={() => setEditing(null)}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <section className="card review-go">
            <p>{t(locale, 'web.review.hint')}</p>
            <button type="button" className="btn" onClick={onDone}>
              {t(locale, 'web.review.noSend')}
            </button>
            {view.email.ready && s.good > 0 && (
              <>
                <input type="email" inputMode="email" autoComplete="off" aria-label={t(locale, 'prompt.email')} placeholder={t(locale, 'prompt.email')} value={to} onChange={(e) => setTo(e.target.value)} />
                <button type="button" className="btn primary" disabled={busy} onClick={sendReport}>
                  {t(locale, 'web.review.send')}
                </button>
              </>
            )}
            {!view.email.ready && <span className="mark-hint">{t(locale, 'web.sum.mailNotSetup')}</span>}
          </section>
        </>
      )}
    </div>
  );
}

/** Saved when the field is left, or with Enter; an empty field stays as it is. */
function KgField({ batchId, kg, label, locale, send, notify, onSaved }: { batchId: string; kg: number | null; label: string; locale: Locale; send(c: Command): Promise<Result<unknown>>; notify(text: string, kind: 'error'): void; onSaved(): void }) {
  const opened = formatKgInput(locale, kg);
  const [text, setText] = useState(opened);
  const [bad, setBad] = useState(false);
  const saving = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const save = (): void => {
    if (saving.current || text.trim() === opened.trim()) return;
    if (text.trim() === '') return setText(opened);
    saving.current = true;
    void saveWeight(send, batchId, text, t(locale, 'prompt.invalidNumber'), opened).then((r) => {
      saving.current = false;
      if (!r.ok) notify(r.error, 'error');
      else onSaved();
      if (alive.current) setBad(!r.ok);
    });
  };
  return (
    <input
      className="review-kg num"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      placeholder="kg"
      aria-label={label}
      aria-invalid={bad}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        setBad(false);
      }}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}
