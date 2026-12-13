import { t, type Locale } from '@roast/i18n';
import { SetCard } from './fields';

export interface ResetCardProps {
  locale: Locale;
  /** False while a roast is running: roastd refuses the reset then, so the card says so up front. */
  allowed: boolean;
  onOpen(): void;
}

/** The danger zone: what a reset clears and keeps, and the button that opens the confirm dialog. */
export function ResetCard({ locale, allowed, onOpen }: ResetCardProps) {
  return (
    <SetCard id="set-reset" title={t(locale, 'web.set.section.reset')} tone="danger">
      <p className="set-p">{t(locale, 'web.reset.what')}</p>
      <p className="set-p">{t(locale, 'web.reset.kept')}</p>
      <p className="set-p warn-hint">{t(locale, 'web.reset.warn')}</p>
      {!allowed && (
        <p className="set-p err" role="status">
          {t(locale, 'web.set.resetRunning')}
        </p>
      )}
      <div>
        <button type="button" className="btn danger set-btn" disabled={!allowed} onClick={onOpen}>
          {t(locale, 'web.reset.title')}
        </button>
      </div>
    </SetCard>
  );
}
