import { t } from '@roast/i18n';
import { NumberField, SetCard, errorOf, type CardProps } from './fields';

/** The batch numbers. Weight and first crack apply at once; the rest need a roastd restart (the note under Save says so). */
export function BatchCard({ locale, form, errors, onChange }: CardProps) {
  return (
    <SetCard id="set-batch" title={t(locale, 'web.set.section.batch')}>
      <div className="sf-grid">
        <NumberField locale={locale} id="set-weight" label={t(locale, 'onb.f.weight')} value={form.defaultWeightKg} onChange={(defaultWeightKg) => onChange({ defaultWeightKg })} error={errorOf(locale, errors, 'defaultWeightKg')} />
        <NumberField locale={locale} id="set-dryend" label={t(locale, 'onb.f.dryEnd')} value={form.dryEndC} onChange={(dryEndC) => onChange({ dryEndC })} error={errorOf(locale, errors, 'dryEndC')} />
        <NumberField
          locale={locale}
          id="set-fc"
          label={t(locale, 'web.set.firstCrack')}
          hint={t(locale, 'web.set.firstCrackHint')}
          value={form.firstCrackC}
          onChange={(firstCrackC) => onChange({ firstCrackC })}
          error={errorOf(locale, errors, 'firstCrackC')}
        />
        <NumberField locale={locale} id="set-ror" label={t(locale, 'onb.f.ror')} value={form.rorWindowSec} onChange={(rorWindowSec) => onChange({ rorWindowSec })} error={errorOf(locale, errors, 'rorWindowSec')} />
        <NumberField
          locale={locale}
          id="set-tprise"
          label={t(locale, 'web.set.tpRise')}
          hint={t(locale, 'web.set.tpRiseHint')}
          value={form.tpRiseC}
          onChange={(tpRiseC) => onChange({ tpRiseC })}
          error={errorOf(locale, errors, 'tpRiseC')}
        />
        <NumberField
          locale={locale}
          id="set-tpcons"
          label={t(locale, 'web.set.tpConsecutive')}
          hint={t(locale, 'web.set.tpConsecutiveHint')}
          value={form.tpConsecutive}
          onChange={(tpConsecutive) => onChange({ tpConsecutive })}
          error={errorOf(locale, errors, 'tpConsecutive')}
        />
      </div>
    </SetCard>
  );
}
