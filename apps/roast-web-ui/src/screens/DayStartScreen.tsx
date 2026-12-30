import { useState } from 'react';
import type { ViewModel } from '@roast/client';
import type { Coffee, Result } from '@roast/core';
import { t } from '@roast/i18n';
import { BATCH_KG, type Command } from '@roast/protocol/browser';
import { CoffeeFields, kgText, knownCoffees, SPECIES_LABEL, Stepper, usePlanSend } from '../components/PlanRow';

export interface DayStartScreenProps {
  view: ViewModel;
  offline: boolean;
  /** Who roasts on this device ('' until chosen), and how to ask. */
  operator: string;
  onAskOperator(): void;
  send(c: Command): Promise<Result<unknown>>;
  onError(text: string): void;
  /** To the roast screen without a roast day: Charge is pressed for every batch. */
  onSkip(): void;
}

/** Before the first batch: who roasts, and which coffees, once for the whole day. The plan may stay empty. */
export function DayStartScreen({ view, offline, operator, onAskOperator, send, onError, onSkip }: DayStartScreenProps) {
  const { locale } = view;
  const items = view.snapshot?.plan?.items ?? [];
  const recent = view.snapshot?.recentCoffees ?? [];
  const { busy, run } = usePlanSend(locale, send, onError);
  const [fresh, setFresh] = useState<Coffee | null>(null);
  const off = offline || busy;
  const more = knownCoffees([], recent).filter((c) => !items.some((i) => knownCoffees([i], [c]).length === 1));
  const batches = items.reduce((n, i) => n + i.left, 0);
  const kg = items.reduce((n, i) => n + i.left * i.weightKg, 0);
  const add = (c: Coffee): void => run({ cmd: 'plan', action: 'add', lot: c.lot.trim(), species: c.species, weightKg: c.weightKg, count: 1, next: false }, () => setFresh(null));

  return (
    <div className="daystart">
      <div className="daystart-body">
        <section className="panel daystart-who">
          <span className="lbl">{t(locale, 'web.next.operator')}</span>
          <button type="button" className="btn on" onClick={onAskOperator}>
            {operator === '' ? t(locale, 'web.operator.title') : operator}
          </button>
        </section>
        <section className="panel daystart-plan" aria-labelledby="daystart-what">
          <h2 id="daystart-what">{t(locale, 'web.day.what')}</h2>
          {items.length === 0 && <p className="daystart-none">{t(locale, 'web.day.none')}</p>}
          <ul>
            {items.map((i) => (
              <li key={i.id}>
                <div className="daystart-name">
                  <strong>{i.lot}</strong>
                  {i.species && <span>{t(locale, SPECIES_LABEL[i.species])}</span>}
                </div>
                <Stepper value={i.weightKg} text={kgText(locale, i.weightKg)} lo={BATCH_KG.min} hi={BATCH_KG.max} disabled={off} less={t(locale, 'web.plan.lessKg')} more={t(locale, 'web.plan.moreKg')} onValue={(weightKg) => run({ cmd: 'plan', action: 'set', id: i.id, weightKg })} />
                <Stepper value={i.left} text={t(locale, 'web.plan.batches', { n: i.left })} lo={0} hi={99} disabled={off} less={t(locale, 'web.plan.lessBatches')} more={t(locale, 'web.plan.moreBatches')} onValue={(left) => run({ cmd: 'plan', action: 'set', id: i.id, left })} />
                <button type="button" className="btn stop daystart-remove" disabled={off} aria-label={t(locale, 'web.plan.remove', { lot: i.lot })} onClick={() => run({ cmd: 'plan', action: 'remove', id: i.id })}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          {fresh ? (
            <form
              className="daystart-new"
              onSubmit={(e) => {
                e.preventDefault();
                if (fresh.lot.trim() !== '') add(fresh);
              }}
            >
              <CoffeeFields locale={locale} coffee={fresh} onCoffee={setFresh} />
              <button type="button" className="btn" onClick={() => setFresh(null)}>
                {t(locale, 'web.edit.cancel')}
              </button>
              <button type="submit" className="btn primary" disabled={off || fresh.lot.trim() === ''}>
                {t(locale, 'web.day.addToList')}
              </button>
            </form>
          ) : (
            <div className="daystart-more">
              {more.length > 0 && <span className="lbl">{t(locale, 'web.day.recent')}</span>}
              {more.map((c) => (
                <button key={`${c.lot}|${c.species}`} type="button" className="btn" disabled={off} onClick={() => add(c)}>
                  + {c.lot}
                </button>
              ))}
              <button type="button" className="btn" disabled={off} onClick={() => setFresh({ lot: '', species: null, weightKg: view.defaults.weightKg })}>
                {t(locale, 'web.plan.new')}
              </button>
            </div>
          )}
        </section>
      </div>
      <section className="panel daystart-go">
        {batches > 0 && (
          <div className="daystart-total">
            <span className="lbl">{t(locale, 'web.day.plan')}</span>
            <strong className="num">
              {t(locale, 'web.plan.batches', { n: batches })} · {kgText(locale, kg)}
            </strong>
          </div>
        )}
        <p>{t(locale, 'web.day.hint')}</p>
        <button type="button" className="btn" onClick={onSkip}>
          {t(locale, 'web.day.skip')}
        </button>
        <button type="button" className="btn primary" disabled={off} onClick={() => (operator === '' ? onAskOperator() : run({ cmd: 'day', action: 'start' }))}>
          {t(locale, 'web.day.start')}
        </button>
      </section>
    </div>
  );
}

/** A summary this old belongs to an earlier roast: it no longer keeps the start of the day off the screen. */
const SUMMARY_FRESH_MS = 3600_000;

/** No roast day runs, nothing is in the drum, and the last batch is not still being looked at. */
export function asksForDay(view: Pick<ViewModel, 'state' | 'batch' | 'snapshot'>, now: number): boolean {
  if (!view.snapshot || view.snapshot.plan === undefined || view.snapshot.day) return false;
  if (view.state === 'SUMMARY') return now - (view.batch?.endedAt ?? 0) > SUMMARY_FRESH_MS;
  return view.state === 'IDLE';
}
