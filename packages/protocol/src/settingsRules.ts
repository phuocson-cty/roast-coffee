/**
 * The settings rules that roastd enforces and a screen must know before it asks: written once, so a screen can never be
 * stricter or looser than roastd. Browser-safe: no Node imports.
 */

/** The numbers of one batch: what roastd accepts, and whether only whole numbers. */
export const BATCH_LIMITS = {
  defaultWeightKg: { min: 0.1, max: 100, integer: false },
  dryEndC: { min: 50, max: 300, integer: false },
  firstCrackC: { min: 100, max: 300, integer: false },
  rorWindowSec: { min: 5, max: 120, integer: true },
  tpRiseC: { min: 0.1, max: 10, integer: false },
  tpConsecutive: { min: 1, max: 30, integer: true },
} as const;

export const SMTP_PORT_LIMITS = { min: 1, max: 65535 } as const;

/** The batch id prefix. */
export const PREFIX_PATTERN = /^[A-Z0-9]{1,8}$/;

/** The parts of a mail account that decide where the saved password would be sent. */
export interface MailTarget {
  host: unknown;
  port: unknown;
  user: unknown;
  secure: unknown;
}

/**
 * Whether the password must be typed again to change `saved` into `next`: there is none to keep, or the account now
 * points somewhere else (host, port, user, or TLS turned off). Otherwise anyone who can change settings could have the
 * stored password sent to a server of their choosing.
 */
export function passwordNeededAgain(saved: MailTarget | null | undefined, next: MailTarget, hasSavedPassword: boolean): boolean {
  if (!saved || !hasSavedPassword) return true;
  return next.host !== saved.host || next.port !== saved.port || next.user !== saved.user || (saved.secure === true && next.secure === false);
}
