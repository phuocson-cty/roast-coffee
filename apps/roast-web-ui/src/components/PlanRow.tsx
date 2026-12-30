import { useEffect, useRef, useState } from 'react';
import { SPECIES, type Coffee, type PlanItem, type Result, type Species } from '@roast/core';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { BATCH_KG, LOT_MAX, type Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { formatNumber } from '../numfmt';

export const SPECIES_LABEL: Record<Species, MessageKey> = {
  robusta: 'web.species.robusta',
  arabica: 'web.species.arabica',
  liberica: 'web.species.liberica',
};
export const kgText = (locale: Locale, kg: number): string => `${formatNumber(locale, kg, Number.isInteger(kg) ? 0 : 1)} kg`;

type Send = (c: Command) => Promise<Result<unknown>>;

/** Sends one command at a time and says what went wrong; `then` runs when it was done. */
export function usePlanSend(locale: Locale, send: Send, onError: (text: string) => void): { busy: boolean; run(cmd: Command, then?: () => void): void } {
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const run = (cmd: Command, then?: () => void): void => {
    if (busy) return;
    setBusy(true);
    void send(cmd)
      .then(
        (r) => (r.ok ? null : errorText(locale, r)),
        (e: unknown) => (e instanceof Error ? e.message : String(e)),
      )
      .then((error) => {
        if (error !== null) onError(error);
        if (!alive.current) return;
        setBusy(false);
        if (error === null) then?.();
      });
  };
  return { busy, run };
}

/** A number with a button on either side. */
export function Stepper({ value, text = String(value), lo, hi, less, more, disabled, onValue }: { value: number; text?: string; lo: number; hi: number; less: string; more: string; disabled?: boolean; onValue(v: number): void }) {
  return (
    <div className="stepper">
      <button type="button" className="btn" aria-label={less} disabled={disabled || value <= lo} onClick={() => onValue(Math.max(lo, value - 1))}>
        −
      </button>
      <span className="num">{text}</span>
      <button type="button" className="btn" aria-label={more} disabled={disabled || value >= hi} onClick={() => onValue(Math.min(hi, value + 1))}>
        +
      </button>
    </div>
  );
}

/** Names a coffee that is not among the recent ones. */
export function CoffeeFields({ locale, coffee, onCoffee }: { locale: Locale; coffee: Coffee; onCoffee(c: Coffee): void }) {
  return (
    <div className="coffee-new">
      <div className="coffee-kinds" role="group" aria-label={t(locale, 'web.next.species')}>
        {SPECIES.map((s) => (
          <button key={s} type="button" className={coffee.species === s ? 'btn on' : 'btn'} aria-pressed={coffee.species === s} onClick={() => onCoffee({ ...coffee, species: coffee.species === s ? null : s })}>
            {t(locale, SPECIES_LABEL[s])}
          </button>
        ))}
      </div>
      <input type="text" autoFocus value={coffee.lot} maxLength={LOT_MAX} autoComplete="off" autoCapitalize="off" aria-label={t(locale, 'web.next.material')} placeholder={t(locale, 'web.next.materialHint')} onChange={(e) => onCoffee({ ...coffee, lot: e.target.value })} />
    </div>
  );
}

export interface PlanRowProps {
  locale: Locale;
  items: readonly PlanItem[];
  nextId: string | null;
  /** The coffees roasted lately. */
  recent: readonly Coffee[];
  /** What a batch is taken for when the plan has nothing left. */
  fallback: Coffee;
  enabled: boolean;
  send: Send;
  onError(text: string): void;
}

/**
 * What the next batch is, under the chart: the coffees of the plan that still have batches left, one tap to put another first,
 * and "+ Add batch" for an order that comes in meanwhile. The batch in the drum is not touched by any of it.
 */
export function PlanRow(props: PlanRowProps) {
  const { locale, items, nextId, fallback, enabled, send, onError } = props;
  const [adding, setAdding] = useState(false);
  const { busy, run } = usePlanSend(locale, send, onError);
  if (adding) return <AddRow {...props} onClose={() => setAdding(false)} />;
  const left = items.filter((i) => i.left > 0);
  return (
    <section className="plan-row" aria-label={t(locale, 'web.plan.next')}>
      <div className="plan-title">
        <strong>{t(locale, 'web.plan.next')}</strong>
        <span>{left.length > 1 ? t(locale, 'web.plan.tapToChange') : left.length === 0 ? t(locale, 'web.plan.empty') : null}</span>
      </div>
      <div className="plan-picks">
        {left.map((i) => (
          <button key={i.id} type="button" className={i.id === nextId ? 'plan-pick on' : 'plan-pick'} aria-pressed={i.id === nextId} disabled={!enabled || busy} onClick={() => i.id !== nextId && run({ cmd: 'plan', action: 'next', id: i.id })}>
            <strong>{i.lot}</strong>
            <span>
              {kgText(locale, i.weightKg)} · {t(locale, 'web.plan.left', { n: i.left })}
            </span>
          </button>
        ))}
        {left.length === 0 && (
          <span className="plan-pick same">
            <strong>{fallback.lot}</strong>
            <span>{kgText(locale, fallback.weightKg)}</span>
          </span>
        )}
      </div>
      <button type="button" className="btn plan-add" onClick={() => setAdding(true)}>
        {t(locale, 'web.plan.add')}
      </button>
    </section>
  );
}

function AddRow({ locale, items, recent, enabled, send, onError, onClose }: PlanRowProps & { onClose(): void }) {
  const known = knownCoffees(items, recent);
  const [coffee, setCoffee] = useState<Coffee | null>(null);
  const [fresh, setFresh] = useState(known.length === 0);
  const { busy, run } = usePlanSend(locale, send, onError);
  const chosen: Coffee = coffee ?? { lot: '', species: null, weightKg: known[0]?.weightKg ?? 15 };
  const add = (next: boolean): void => run({ cmd: 'plan', action: 'add', ...chosen, lot: chosen.lot.trim(), count: 1, next }, onClose);
  const off = !enabled || busy || chosen.lot.trim() === '';
  return (
    <section
      className="plan-row adding"
      aria-label={t(locale, 'web.plan.addTitle')}
      // The letter shortcuts and Enter must not press a mark from inside the row.
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="plan-title">
        <strong>{t(locale, 'web.plan.addTitle')}</strong>
      </div>
      {fresh ? (
        <CoffeeFields locale={locale} coffee={chosen} onCoffee={setCoffee} />
      ) : (
        <div className="plan-picks">
          {known.map((c) => (
            <button key={`${c.lot}|${c.species}`} type="button" className={c === coffee || (coffee !== null && same(c, coffee)) ? 'plan-pick on' : 'plan-pick'} aria-pressed={coffee !== null && same(c, coffee)} onClick={() => setCoffee({ lot: c.lot, species: c.species, weightKg: c.weightKg })}>
              <strong>{c.lot}</strong>
              {c.species && <span>{t(locale, SPECIES_LABEL[c.species])}</span>}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setCoffee(null);
              setFresh(true);
            }}
          >
            {t(locale, 'web.plan.new')}
          </button>
        </div>
      )}
      <Stepper value={chosen.weightKg} text={kgText(locale, chosen.weightKg)} lo={BATCH_KG.min} hi={BATCH_KG.max} less={t(locale, 'web.plan.lessKg')} more={t(locale, 'web.plan.moreKg')} onValue={(weightKg) => setCoffee({ ...chosen, weightKg })} />
      <div className="plan-actions">
        <button type="button" className="btn" disabled={off} onClick={() => add(false)}>
          {t(locale, 'web.plan.atEnd')}
        </button>
        <button type="button" className="btn primary" disabled={off} onClick={() => add(true)}>
          {t(locale, 'web.plan.goNext')}
        </button>
        <button type="button" className="btn plan-close" aria-label={t(locale, 'web.plan.close')} onClick={onClose}>
          ×
        </button>
      </div>
    </section>
  );
}

const same = (a: Pick<Coffee, 'lot' | 'species'>, b: Pick<Coffee, 'lot' | 'species'>): boolean => a.species === b.species && a.lot.trim().toLocaleLowerCase() === b.lot.trim().toLocaleLowerCase();

/** The coffees of the plan, then the recent ones, each once. */
export function knownCoffees(items: readonly Coffee[], recent: readonly Coffee[]): Coffee[] {
  const out: Coffee[] = [];
  for (const c of [...items, ...recent]) if (!out.some((o) => same(o, c))) out.push(c);
  return out;
}
