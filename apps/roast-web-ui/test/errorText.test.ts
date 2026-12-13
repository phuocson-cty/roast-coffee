import { expect, test } from 'vitest';
import { t } from '@roast/i18n';
import { errorText } from '../src/app/errorText';

const fail = (code: string, message: string, reason?: string) => ({ ok: false as const, code: code as never, message, ...(reason && { reason: reason as never }) });

test('a bare pin_required is the PIN-check message in both languages', () => {
  expect(errorText('vi', fail('BAD_REQUEST', 'pin_required'))).toBe(t('vi', 'web.pin.failed'));
  expect(errorText('en', fail('BAD_REQUEST', 'pin_required'))).toBe(t('en', 'web.pin.failed'));
});

test('each reason has its own words in both languages, whatever roastd wrote', () => {
  const cases: Array<[string, string]> = [
    ['email_not_set_up', 'web.sum.mailNotSetup'],
    ['email_rate_limit', 'web.err.rateLimit'],
    ['smtp_password_required', 'onb.passwordRequired'],
    ['unknown_profile', 'web.set.unknownProfile'],
    ['port_required', 'onb.portRequired'],
    ['bad_prefix', 'onb.prefixInvalid'],
    ['reset_while_roasting', 'web.set.resetRunning'],
    ['settings_read_only', 'web.set.readOnly'],
  ];
  for (const [reason, key] of cases) {
    for (const locale of ['vi', 'en'] as const) {
      const shown = errorText(locale, fail('BAD_REQUEST', 'any English text', reason));
      expect(shown, reason).toBe(t(locale, key as never));
      expect(shown, reason).not.toBe(key);
    }
  }
});

test('NOT_FOUND is translated whatever the daemon wrote', () => {
  expect(errorText('vi', fail('NOT_FOUND', 'no batch PS-1'))).toBe(t('vi', 'web.err.notFound'));
  expect(errorText('en', fail('NOT_FOUND', 'no batch PS-1'))).toBe(t('en', 'web.err.notFound'));
});

test('any other message is the daemon text unchanged', () => {
  expect(errorText('vi', fail('INVALID_STATE', 'batch PS-1 is aborted: only a dropped batch is emailed'))).toBe(
    'batch PS-1 is aborted: only a dropped batch is emailed',
  );
  expect(errorText('vi', fail('INTERNAL', 'boom'))).toBe('boom');
  expect(errorText('vi', fail('INVALID_STATE', 'some other state'))).toBe('some other state');
});

test('wording alone is never matched: without a reason the text is shown as it came', () => {
  expect(errorText('vi', fail('INVALID_STATE', 'email is not set up'))).toBe('email is not set up');
});

test('other settings errors stay as roastd wrote them', () => {
  expect(errorText('vi', fail('BAD_REQUEST', 'smtp.from: must be one email address, without a display name'))).toBe(
    'smtp.from: must be one email address, without a display name',
  );
  expect(errorText('vi', fail('BAD_REQUEST', 'roastery.logo: must be at most 1 MB'))).toBe('roastery.logo: must be at most 1 MB');
});

test('an already translated message passes through', () => {
  const m = t('vi', 'flow.notConnected');
  expect(errorText('vi', fail('BAD_REQUEST', m))).toBe(m);
});
