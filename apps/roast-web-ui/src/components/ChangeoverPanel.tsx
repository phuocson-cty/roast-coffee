import { useEffect, useRef, useState } from 'react';
import { fmt } from '@roast/client';
import { curveAt, type Result, type Sample } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { Changeover, Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { formatNumber } from '../numfmt';
import { RemoveButton, StepButtons } from './MarkControls';

type Swapped = Extract<Changeover, { kind: 'swapped' }>;

/** The number of the day in a batch id: `PS-20261230-02` is 2. */
export const dayNumber = (batchId: string): string => String(Number(/(\d+)$/.exec(batchId)?.[1] ?? 0));

/**
 * What roastd saw between two batches, under the chart until someone answers: the beans left (nothing to press), then the next
 * ones went in. Its times stand when nobody answers, so a hand that is busy may leave it.
 */
export function ChangeoverPanel({ locale, seen, batchId, samples, enabled, send, onError }: {
  locale: Locale;
  seen: Changeover;
  batchId: string;
  /** The curve of the running batch. */
  samples: readonly Sample[];
  enabled: boolean;
  send(c: Command): Promise<Result<unknown>>;
  onError(text: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ dropT: number; chargeT: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const answer = (cmd: Command): void => {
    if (busy) return;
    setBusy(true);
    void send(cmd)
      .then(
        (r) => (r.ok ? null : errorText(locale, r)),
        (e: unknown) => (e instanceof Error ? e.message : String(e)),
      )
      .then((error) => {
        if (error !== null) onError(error);
        if (alive.current) setBusy(false);
      });
  };
  const off = !enabled || busy;
  const reject = (): void => answer({ cmd: 'changeover', action: 'reject' });

  if (seen.kind === 'out') {
    return (
      <section className="swap-panel" aria-label={t(locale, 'web.swap.out')}>
        <Fact label={t(locale, 'web.swap.out')} time={fmt.elapsed(seen.t)} bt={seen.bt} locale={locale} />
        <p className="swap-hint">{t(locale, 'web.swap.hint')}</p>
        <div className="swap-actions">
          <button type="button" className="btn" disabled={off} onClick={reject}>
            {t(locale, 'web.swap.notOut')}
          </button>
        </div>
      </section>
    );
  }

  const prev = dayNumber(seen.prevId);
  const next = dayNumber(batchId);
  if (editing === null) {
    return (
      <section className="swap-panel" aria-label={t(locale, 'web.swap.title')}>
        <Fact label={t(locale, 'web.swap.dropped', { n: prev })} time={fmt.elapsed(seen.dropT)} bt={seen.dropBt} locale={locale} />
        <Fact label={t(locale, 'web.swap.charged', { n: next })} time={t(locale, 'web.swap.seconds', { n: Math.round(seen.chargeT - seen.dropT) })} bt={seen.chargeBt} locale={locale} />
        <div className="swap-actions">
          <button type="button" className="btn" disabled={off} onClick={() => setEditing({ dropT: seen.dropT, chargeT: seen.chargeT })}>
            {t(locale, 'web.swap.edit')}
          </button>
          <button type="button" className="btn primary" disabled={off} onClick={() => answer({ cmd: 'changeover', action: 'confirm' })}>
            {t(locale, 'web.chip.yes')}
          </button>
        </div>
      </section>
    );
  }

  const { dropT, chargeT } = editing;
  const btAt = (at: number, was: number, bt: number | null): number | null => (at === was ? bt : curveAt(samples, at - seen.chargeT).bt);
  const row = (label: string, at: number, bt: number | null, limits: { lo: number; hi: number }, set: (to: number) => void) => (
    <div className="swap-row" role="group" aria-label={label}>
      <Fact label={label} time={fmt.elapsed(at)} bt={bt} locale={locale} />
      <StepButtons locale={locale} at={at} limits={limits} onAt={set} />
    </div>
  );
  return (
    <section
      className="swap-panel editing"
      aria-label={t(locale, 'web.swap.title')}
      // The letter shortcuts and Enter must not press a mark from inside the panel.
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') setEditing(null);
      }}
    >
      <div className="swap-rows">
        {row(t(locale, 'web.swap.dropN', { n: prev }), dropT, btAt(dropT, seen.dropT, seen.dropBt), { lo: seen.limits.lo, hi: chargeT }, (to) => setEditing({ dropT: to, chargeT }))}
        {row(t(locale, 'web.swap.chargeN', { n: next }), chargeT, btAt(chargeT, seen.chargeT, seen.chargeBt), { lo: dropT, hi: seen.limits.hi }, (to) => setEditing({ dropT, chargeT: to }))}
      </div>
      <div className="swap-actions">
        {seen.rejoin && <RemoveButton locale={locale} disabled={off} onRemove={reject} label={t(locale, 'web.swap.rejoin', { n: prev })} />}
        <button type="button" className="btn" onClick={() => setEditing(null)}>
          {t(locale, 'web.edit.cancel')}
        </button>
        <button type="button" className="btn primary" disabled={off} onClick={() => answer(moved(seen, dropT, chargeT) ? { cmd: 'changeover', action: 'adjust', dropT, chargeT } : { cmd: 'changeover', action: 'confirm' })}>
          {t(locale, 'web.edit.save')}
        </button>
      </div>
    </section>
  );
}

const moved = (seen: Swapped, dropT: number, chargeT: number): boolean => dropT !== seen.dropT || chargeT !== seen.chargeT;

function Fact({ locale, label, time, bt }: { locale: Locale; label: string; time: string; bt: number | null }) {
  return (
    <div className="swap-fact">
      <span className="swap-label">{label}</span>
      <span className="num">
        {time} <span className="mark-bt">{bt === null ? '—' : `${formatNumber(locale, bt, 1)}°`}</span>
      </span>
    </div>
  );
}
