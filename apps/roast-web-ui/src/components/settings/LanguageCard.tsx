import { LOCALES, languageName, t } from '@roast/i18n';
import { SetCard, type CardProps } from './fields';

/** The language of every screen and of the reports roastd sends: a button per language, the chosen one pressed. */
export function LanguageCard({ locale, form, onChange }: CardProps) {
  return (
    <SetCard id="set-language" title={t(locale, 'web.set.section.language')}>
      <div className="seg" role="group" aria-label={t(locale, 'onb.step.language')}>
        {LOCALES.map((l) => (
          <button key={l} type="button" className={form.locale === l ? 'seg-btn on' : 'seg-btn'} aria-pressed={form.locale === l} onClick={() => onChange({ locale: l })}>
            {languageName(l)}
          </button>
        ))}
      </div>
    </SetCard>
  );
}
