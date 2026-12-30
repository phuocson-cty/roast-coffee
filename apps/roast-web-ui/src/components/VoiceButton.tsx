import { t, type Locale } from '@roast/i18n';
import type { VoiceStatus } from '../voice/voiceState';

const LABEL = { off: 'web.voice.turnOn', on: 'web.voice.turnOff', waiting: 'web.voice.tap' } as const;

/** Turns the spoken announcements of this device on and off. Dashed: on, but silent until it is tapped. */
export function VoiceButton({ locale, status, onPress }: { locale: Locale; status: VoiceStatus; onPress(): void }) {
  return (
    <button type="button" className={`btn voice-btn is-${status}`} aria-label={t(locale, LABEL[status])} title={t(locale, LABEL[status])} aria-pressed={status !== 'off'} onClick={onPress}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 5 6 9H3v6h3l5 4z" />
        {status === 'off' ? (
          <path d="m16 9 6 6M22 9l-6 6" />
        ) : (
          <>
            <path d="M15 9.5a3.5 3.5 0 0 1 0 5" />
            <path d="M18 7a7 7 0 0 1 0 10" />
          </>
        )}
      </svg>
    </button>
  );
}
