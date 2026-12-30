import type { FailureReason, Result } from '@roast/core';
import { t, type Locale, type MessageKey } from '@roast/i18n';

/** The screen's words for each reason roastd gives; the type makes a new reason without words a compile error. */
const REASON_KEYS: Record<FailureReason, MessageKey> = {
  email_not_set_up: 'web.sum.mailNotSetup',
  email_rate_limit: 'web.err.rateLimit',
  smtp_password_required: 'onb.passwordRequired',
  unknown_profile: 'web.set.unknownProfile',
  port_required: 'onb.portRequired',
  bad_prefix: 'onb.prefixInvalid',
  reset_while_roasting: 'web.set.resetRunning',
  settings_read_only: 'web.set.readOnly',
  mark_out_of_range: 'web.err.markRange',
  just_changed_over: 'web.err.justChangedOver',
  changeover_out_of_range: 'web.err.swapRange',
  changeover_gone: 'web.err.swapGone',
  plan_item_gone: 'web.err.planGone',
  day_still_roasting: 'web.err.dayRoasting',
};

/**
 * The text to show for a failed result: roastd and the bridge answer in English, the screens are Vietnamese.
 * A refusal with a reason gets the screen's own words; anything else is the daemon's message, unchanged.
 */
export function errorText(locale: Locale, result: Extract<Result<unknown>, { ok: false }>): string {
  const { code, message, reason } = result;
  if (message === 'pin_required') return t(locale, 'web.pin.failed'); // the bridge still refused after the PIN was asked twice
  if (reason) return t(locale, REASON_KEYS[reason]);
  if (code === 'NOT_FOUND') return t(locale, 'web.err.notFound');
  return message;
}
