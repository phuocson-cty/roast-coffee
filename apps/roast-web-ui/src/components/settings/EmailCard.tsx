import { useState } from 'react';
import { t } from '@roast/i18n';
import { isEmailAddress, type PublicSettings } from '@roast/protocol/browser';
import { GMAIL } from '../../settings/prefix';
import { mailDirty } from '../../settings/saveState';
import { CheckField, NumberField, SetCard, TextField, errorOf, type CardProps } from './fields';

export interface EmailCardProps extends CardProps {
  /** The settings as roastd has them: what the test e-mail will use, and whether a password and a default recipient are saved. */
  saved: PublicSettings;
  /** The password error from the save check (it belongs to no input of `errors`). */
  passwordError?: string;
  /** Sends the test e-mail; resolves with the failure text, or null when it was sent. */
  onTest(to: string): Promise<string | null>;
}

/**
 * The e-mail block: off, or the server, the sender, the password (never shown, only whether one is saved) and the default
 * recipient, plus a button that sends a test e-mail with the saved settings. The fields exist only while the box is ticked,
 * and field errors exist only then too, so an error is never hidden behind the switch.
 */
export function EmailCard({ locale, form, errors, onChange, saved, passwordError, onTest }: EmailCardProps) {
  const [testTo, setTestTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const on = form.emailEnabled;
  const typed = form.password !== '';
  const pwStatus = typed ? 'onb.pw.set' : saved.smtpPasswordSet ? 'onb.pw.keep' : 'onb.pw.none';

  const savedTo = saved.smtp?.defaultTo ?? '';
  const target = testTo.trim() !== '' ? testTo.trim() : savedTo;
  const canTest = saved.smtp !== null && !busy;
  // The test sends with what roastd has saved: say so when the screen shows something else.
  const showTestHint = saved.smtp === null || mailDirty(saved, form);

  const runTest = async (): Promise<void> => {
    if (target === '') return setTestError(t(locale, 'web.set.testNoTo'));
    if (!isEmailAddress(target)) return setTestError(t(locale, 'onb.err.email'));
    setTestError(null);
    setBusy(true);
    try {
      setTestError(await onTest(target));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SetCard id="set-email" title={t(locale, 'web.set.section.email')}>
      <CheckField id="set-email-on" label={t(locale, 'web.set.emailEnable')} checked={on} onChange={(emailEnabled) => onChange({ emailEnabled })} />
      {on && (
        <>
          <div>
            <button
              type="button"
              className="btn set-btn"
              onClick={() => onChange({ smtpHost: GMAIL.host, smtpPort: String(GMAIL.port), smtpSecure: GMAIL.secure })}
            >
              {t(locale, 'web.set.gmail')}
            </button>
          </div>
          <div className="sf-grid">
            <TextField id="set-host" label={t(locale, 'onb.f.smtpHost')} value={form.smtpHost} onChange={(smtpHost) => onChange({ smtpHost })} error={errorOf(locale, errors, 'smtpHost')} inputMode="text" />
            <NumberField locale="en" id="set-smtp-port" label={t(locale, 'onb.f.smtpPort')} value={form.smtpPort} onChange={(smtpPort) => onChange({ smtpPort })} error={errorOf(locale, errors, 'smtpPort')} />
          </div>
          <CheckField id="set-secure" label={t(locale, 'web.set.smtpSecure')} checked={form.smtpSecure} onChange={(smtpSecure) => onChange({ smtpSecure })} />
          <div className="sf-grid">
            <TextField id="set-user" label={t(locale, 'onb.f.user')} value={form.smtpUser} onChange={(smtpUser) => onChange({ smtpUser })} error={errorOf(locale, errors, 'smtpUser')} autoComplete="off" />
            <TextField
              id="set-from"
              label={t(locale, 'onb.f.from')}
              value={form.from}
              onChange={(from) => onChange({ from })}
              error={errorOf(locale, errors, 'from')}
              type="email"
              inputMode="email"
            />
          </div>
          <TextField
            id="set-password"
            label={`${t(locale, 'onb.f.password')} (${t(locale, pwStatus)})`}
            value={form.password}
            onChange={(password) => onChange({ password })}
            error={passwordError}
            hint={saved.smtpPasswordSet ? t(locale, 'web.set.pwHint') : undefined}
            type="password"
            autoComplete="new-password"
          />
          <TextField
            id="set-to"
            label={t(locale, 'onb.f.to')}
            value={form.defaultTo}
            onChange={(defaultTo) => onChange({ defaultTo })}
            error={errorOf(locale, errors, 'defaultTo')}
            type="email"
            inputMode="email"
            hint={savedTo !== '' ? t(locale, 'web.set.noClear') : undefined}
            warnHint={savedTo !== '' && form.defaultTo.trim() === ''}
          />
          <TextField
            id="set-manager"
            label={t(locale, 'web.set.managerTo')}
            value={form.managerTo}
            onChange={(managerTo) => onChange({ managerTo })}
            error={errorOf(locale, errors, 'managerTo')}
            type="email"
            inputMode="email"
            hint={t(locale, 'web.set.managerHint')}
          />
          <div className="set-test">
            <TextField
              id="set-test-to"
              label={t(locale, 'web.set.testTo')}
              value={testTo}
              onChange={setTestTo}
              placeholder={savedTo}
              type="email"
              inputMode="email"
              error={testError ?? undefined}
              hint={showTestHint ? t(locale, 'web.set.testHint') : undefined}
            />
            <button type="button" className="btn set-btn" disabled={!canTest} aria-busy={busy} onClick={() => void runTest()}>
              {busy ? t(locale, 'web.set.testSending') : t(locale, 'web.set.testEmail')}
            </button>
          </div>
        </>
      )}
    </SetCard>
  );
}
