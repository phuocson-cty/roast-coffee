import { t, type Locale } from '@roast/i18n';

/**
 * Shown on every tab while roastd says the setup is not complete (a fresh install, or after a reset). On the Settings tab
 * itself `onOpenSettings` is null and there is no button to press.
 */
export function SetupBanner({ locale, onOpenSettings }: { locale: Locale; onOpenSettings: (() => void) | null }) {
  return (
    <div className="banner setup-banner" role="status">
      <strong>{t(locale, 'web.set.setupIncomplete')}</strong>
      {onOpenSettings && (
        <button type="button" className="btn set-btn" onClick={onOpenSettings}>
          {t(locale, 'web.set.openSettings')}
        </button>
      )}
    </div>
  );
}
