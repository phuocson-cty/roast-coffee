import type { KeyboardEvent } from 'react';
import { t, type Locale } from '@roast/i18n';
import { formatNumber } from '../numfmt';
import { megabytes, type VoiceInfo } from '../voice/packs';

export interface VoiceDialogProps {
  locale: Locale;
  voice: VoiceInfo;
  busy: boolean;
  onAnswer(download: boolean): void;
}

/** The sound button was pressed and the voice of this language is not on the Pi: nothing is downloaded without a yes. */
export function VoiceDialog({ locale, voice, busy, onAnswer }: VoiceDialogProps) {
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (!busy) onAnswer(false);
  };
  return (
    <div className="overlay" role="presentation" onKeyDown={onKeyDown}>
      <div className="dialog voice" role="dialog" aria-modal="true" aria-labelledby="voice-title" aria-describedby="voice-why">
        <h2 id="voice-title">{t(locale, 'web.voice.askTitle')}</h2>
        <p id="voice-why" className="why">
          {t(locale, 'web.voice.ask', { size: formatNumber(locale, megabytes(voice.bytes), 1) })}
        </p>
        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => onAnswer(false)}>
            {t(locale, 'web.voice.notNow')}
          </button>
          <button type="button" className="btn main" autoFocus disabled={busy} onClick={() => onAnswer(true)}>
            {t(locale, busy ? 'web.voice.downloading' : 'web.voice.download')}
          </button>
        </div>
      </div>
    </div>
  );
}
