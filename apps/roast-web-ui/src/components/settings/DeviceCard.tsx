import { useRef, useState } from 'react';
import { t, type Locale } from '@roast/i18n';
import type { PinState } from '../../app/pinModel';
import { SetCard } from './fields';

export interface DeviceCardProps {
  locale: Locale;
  /** The name roastd sees on this connection. */
  operator: string;
  /** The PIN state the bridge reported for this connection. Unknown (shown as nothing) while offline. */
  pin: PinState;
  connected: boolean;
  /** True when the whole app has its own PIN, so there is a session to sign out of. */
  appLocked: boolean;
  onChangeOperator(): void;
  /** Opens the create dialog (no PIN is set yet). */
  onSetPin(): void;
  onChangePin(): void;
  /** Locks this connection only; resolves when the bridge answered. */
  onLock(): Promise<void>;
  onSignOut(): Promise<void>;
}

/**
 * "This device": who is roasting here, and this connection's PIN. Nothing here is saved by the Save button: each action
 * takes effect at once. Lock now and Sign out wait for their answer and ignore a second press meanwhile.
 */
export function DeviceCard({ locale, operator, pin, connected, appLocked, onChangeOperator, onSetPin, onChangePin, onLock, onSignOut }: DeviceCardProps) {
  const [busy, setBusy] = useState<'lock' | 'out' | null>(null);
  const busyRef = useRef(false); // synchronous: two taps in one frame must send one request

  const run = async (which: 'lock' | 'out', action: () => Promise<void>): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(which);
    try {
      await action();
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  return (
    <SetCard id="set-device" title={t(locale, 'web.set.section.device')}>
      <div className="dev-row">
        <div className="dev-main">
          <span className="sf-l">{t(locale, 'web.dev.operator')}</span>
          <strong className="dev-val" title={operator}>
            {operator}
          </strong>
        </div>
        <button type="button" className="btn set-btn" onClick={onChangeOperator}>
          {t(locale, 'web.dev.change')}
        </button>
      </div>
      <p className="sf-m dev-warn">{t(locale, 'web.dev.changeWarn')}</p>

      {connected && (
        <div className="dev-sec" role="group" aria-label={t(locale, 'web.dev.pin')}>
          <span className="sf-l">{t(locale, 'web.dev.pin')}</span>
          {pin.set ? (
            <div className="dev-btns">
              <button type="button" className="btn set-btn" onClick={onChangePin}>
                {t(locale, 'web.dev.changePin')}
              </button>
              <button type="button" className="btn set-btn" disabled={!pin.unlocked || busy !== null} onClick={() => void run('lock', onLock)}>
                {t(locale, 'web.dev.lockNow')}
              </button>
            </div>
          ) : (
            <>
              <p className="sf-m dev-warn">{t(locale, 'web.dev.pinNotSet')}</p>
              <button type="button" className="btn set-btn" onClick={onSetPin}>
                {t(locale, 'web.dev.setPin')}
              </button>
            </>
          )}
        </div>
      )}

      {appLocked && (
        <div className="dev-sec">
          <button type="button" className="btn set-btn" disabled={busy !== null} onClick={() => void run('out', onSignOut)}>
            {t(locale, 'web.lock.signOut')}
          </button>
        </div>
      )}
    </SetCard>
  );
}
