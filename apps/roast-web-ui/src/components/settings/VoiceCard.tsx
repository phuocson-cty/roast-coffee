import { useEffect } from 'react';
import { isLocale, languageName, t, type Locale } from '@roast/i18n';
import { formatNumber } from '../../numfmt';
import { megabytes } from '../../voice/packs';
import type { Voice } from '../../voice/useVoice';
import { SetCard } from './fields';

/** The voices of the spoken announcements, one by one: each is downloaded to the Pi only when asked for. */
export function VoiceCard({ locale, voice, active }: { locale: Locale; voice: Pick<Voice, 'voices' | 'busy' | 'change' | 'refresh'>; active: boolean }) {
  const { voices, busy, change, refresh } = voice;
  useEffect(() => {
    if (active) refresh();
  }, [active, refresh]);
  return (
    <SetCard id="set-voice" title={t(locale, 'web.set.section.voice')}>
      <p className="sf-m">{t(locale, 'web.voice.about')}</p>
      {(voices ?? []).map(({ lang, bytes, installed }) => {
        const name = isLocale(lang) ? languageName(lang) : lang;
        const action = installed ? 'web.voice.remove' : 'web.voice.download';
        return (
          <div key={lang} className="dev-row voice-row">
            <div className="dev-main">
              <strong className="dev-val">{name}</strong>
              <span className="sf-m">
                {installed ? t(locale, 'web.voice.installed') : t(locale, 'web.voice.size', { size: formatNumber(locale, megabytes(bytes), 1) })}
              </span>
            </div>
            <button type="button" className="btn set-btn" aria-label={`${t(locale, action)}: ${name}`} disabled={busy !== null} onClick={() => change(lang, installed ? 'DELETE' : 'PUT')}>
              {t(locale, busy === lang ? 'web.voice.working' : action)}
            </button>
          </div>
        );
      })}
    </SetCard>
  );
}
