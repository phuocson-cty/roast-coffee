import { t } from '@roast/i18n';
import { SetCard, type CardProps } from './fields';

const LANGS = ['vi', 'en'] as const;

/** The language of every screen and of the reports roastd sends: two buttons, the chosen one pressed. */
export function LanguageCard({ locale, form, onChange }: CardProps) {
  return (
    <SetCard id="set-language" title={t(locale, 'web.set.section.language')}>
      <div className="seg" role="group" aria-label={t(locale, 'onb.step.language')}>
        {LANGS.map((l) => (
          <button key={l} type="button" className={form.locale === l ? 'seg-btn on' : 'seg-btn'} aria-pressed={form.locale === l} onClick={() => onChange({ locale: l })}>
            {t(locale, `onb.lang.${l}`)}
          </button>
        ))}
      </div>
    </SetCard>
  );
}
