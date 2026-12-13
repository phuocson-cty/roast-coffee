import { t, type Locale } from '@roast/i18n';

/** The batch has run so long that Drop was probably forgotten; shown on every tab while that holds. */
export function LongBatchBanner({ locale, minutes }: { locale: Locale; minutes: number | null }) {
  if (minutes === null) return null;
  return (
    <div className="banner" role="status">
      <strong>{t(locale, 'warn.longBatch', { n: minutes })}</strong>
    </div>
  );
}

/** What went wrong while roastd started, shown on every tab until a start without warnings. The texts are roastd's, in English. */
export function WarningBanner({ locale, warnings }: { locale: Locale; warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="banner config" role="alert">
      <strong>{t(locale, 'web.warn.title')}</strong>
      {warnings.map((w, i) => (
        <span key={i}>{w}</span>
      ))}
    </div>
  );
}
