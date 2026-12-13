import { SPECIES, type Species } from '@roast/core';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { BATCH_KG, LOT_MAX, type Snapshot } from '@roast/protocol/browser';
import { draftToDefaults, type StartDraft } from '../app/startDraft';
import { formatKgInput } from '../review/weightInput';

export interface NextBatchCardProps {
  locale: Locale;
  /** What roastd offers for the next Charge. */
  server: Snapshot['defaults'];
  draft: StartDraft;
  onDraft(d: StartDraft): void;
  /** The name of whoever roasts on this device; empty until one is chosen. */
  operator: string;
  /** Opens the dialog that asks who is roasting. */
  onAskOperator(): void;
  clockSynced: boolean;
}

const SPECIES_LABEL: Record<Species, MessageKey> = {
  robusta: 'web.species.robusta',
  arabica: 'web.species.arabica',
  liberica: 'web.species.liberica',
};

/**
 * The next batch before it is charged, in the dock above the mark bar: what coffee it is, how much, and who roasts. Nothing
 * here is required. Charge uses what is shown, which starts as what the last batch had (see draftToDefaults), so a repeat batch
 * is one press. The detail field shows what Charge will record as a placeholder while it is blank: the remembered name or `Batch-7`.
 */
export function NextBatchCard({ locale, server, draft, onDraft, operator, onAskOperator, clockSynced }: NextBatchCardProps) {
  const now = draftToDefaults(draft, server);
  // A blank field (untouched or cleared) shows what Charge will record as its placeholder: the remembered name, or Batch-N.
  const lotText = draft.lot ?? '';
  const kgText = draft.kg ?? formatKgInput(locale, server.weightKg > 0 ? server.weightKg : null);
  // The one thing that stops Charge: shown on the field, so it is seen before the press.
  const kgBad = !(now.weightKg >= BATCH_KG.min && now.weightKg <= BATCH_KG.max);

  return (
    <div className="nextcard">
      <section className="next" aria-label={t(locale, 'web.next.title')}>
        <div className="next-group next-kinds" role="group" aria-label={t(locale, 'web.next.species')}>
          <div className="lbl">{t(locale, 'web.next.species')}</div>
          {SPECIES.map((s) => {
            const selected = now.species === s;
            return (
              <button
                key={s}
                type="button"
                className={`next-species${selected ? ' on' : ''}`}
                aria-pressed={selected}
                onClick={() => onDraft({ ...draft, species: selected ? null : s })}
              >
                {t(locale, SPECIES_LABEL[s])}
              </button>
            );
          })}
        </div>
        <div className="next-group next-detail">
          <label className="lbl" htmlFor="next-material">
            {t(locale, 'web.next.material')}
          </label>
          <input
            id="next-material"
            type="text"
            value={lotText}
            maxLength={LOT_MAX}
            placeholder={server.lot !== '' ? server.lot : t(locale, 'web.next.materialHint')}
            autoComplete="off"
            autoCapitalize="off"
            onChange={(e) => onDraft({ ...draft, lot: e.target.value })}
          />
        </div>
        <div className="next-group next-weight">
          <label className="lbl" htmlFor="next-kg">
            {t(locale, 'web.next.weight')}
          </label>
          <input
            id="next-kg"
            type="text"
            inputMode="decimal"
            value={kgText}
            maxLength={8}
            autoComplete="off"
            aria-invalid={kgBad}
            onChange={(e) => onDraft({ ...draft, kg: e.target.value })}
          />
          <span className="next-unit" aria-hidden="true">
            kg
          </span>
        </div>
        <div className="next-group next-who">
          <div className="lbl">{t(locale, 'web.next.operator')}</div>
          <button type="button" className="next-operator" onClick={onAskOperator}>
            {operator === '' ? t(locale, 'web.operator.title') : operator}
          </button>
        </div>
        {!clockSynced && <p className="warn next-warn">{t(locale, 'prompt.clockWarning')}</p>}
      </section>
    </div>
  );
}
