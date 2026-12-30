import { parseDecimal } from '@roast/core';
import type { MessageKey } from '@roast/i18n';
import { BATCH_LIMITS, isEmailAddress, PREFIX_PATTERN, SMTP_PORT_LIMITS, type BatchSettings, type PublicSettings } from '@roast/protocol/browser';

/** The machine profile that needs no port, and the port it uses (packages/drivers/machines/simulator.yaml). */
export const SIMULATOR = 'simulator';
export const SIM_PORT = 'sim';

/** Every settings field as the text in its input; the checkboxes are booleans. The order is the order errors are reported in. */
export interface SettingsForm {
  locale: string;
  name: string;
  prefix: string;
  address: string;
  contact: string;
  logo: string;
  profile: string;
  port: string;
  defaultWeightKg: string;
  dryEndC: string;
  /** Empty: not set. */
  firstCrackC: string;
  rorWindowSec: string;
  tpRiseC: string;
  tpConsecutive: string;
  emailEnabled: boolean;
  smtpHost: string;
  smtpPort: string;
  smtpSecure: boolean;
  smtpUser: string;
  from: string;
  defaultTo: string;
  /** Gets every roast report by itself; empty: nobody. */
  managerTo: string;
  /** Never filled from the saved settings: roastd does not send the password, only whether one is set. */
  password: string;
}

export type FormErrors = Partial<Record<keyof SettingsForm, MessageKey>>;

/** The form for the settings as roastd reports them. Numbers use a point; showing a comma is the screen's job. */
export function formFromSettings(s: PublicSettings): SettingsForm {
  const r = s.roastery;
  const m = s.smtp;
  return {
    locale: s.locale,
    name: r?.name ?? '',
    prefix: r?.prefix ?? '',
    address: r?.address ?? '',
    contact: r?.contact ?? '',
    logo: r?.logo ?? '',
    profile: s.machine.profile,
    port: s.machine.port,
    defaultWeightKg: String(s.batch.defaultWeightKg),
    dryEndC: String(s.batch.dryEndC),
    firstCrackC: s.batch.firstCrackC === undefined ? '' : String(s.batch.firstCrackC),
    rorWindowSec: String(s.batch.rorWindowSec),
    tpRiseC: String(s.batch.tpRiseC),
    tpConsecutive: String(s.batch.tpConsecutive),
    emailEnabled: m !== null,
    smtpHost: m?.host ?? '',
    smtpPort: m === null ? '' : String(m.port),
    smtpSecure: m?.secure ?? false,
    smtpUser: m?.user ?? '',
    from: m?.from ?? '',
    defaultTo: m?.defaultTo ?? '',
    managerTo: m?.managerTo ?? '',
    password: '',
  };
}

/** A typed number (comma or point) when it is within `min` to `max` (and whole when `integer`), else null. */
export function numberIn(text: string, min: number, max: number, integer = false): number | null {
  const n = parseDecimal(text);
  if (n === null || n < min || n > max) return null;
  return integer && !Number.isInteger(n) ? null : n;
}

/** The batch numbers: the form field, roastd's limits, and the message for a bad one. One table for validation and patch. */
export const BATCH_FIELDS = [
  { key: 'defaultWeightKg', ...BATCH_LIMITS.defaultWeightKg, error: 'onb.weightRange' },
  { key: 'dryEndC', ...BATCH_LIMITS.dryEndC, error: 'onb.dryEndRange' },
  { key: 'rorWindowSec', ...BATCH_LIMITS.rorWindowSec, error: 'onb.rorRange' },
  { key: 'tpRiseC', ...BATCH_LIMITS.tpRiseC, error: 'web.set.tpRiseRange' },
  { key: 'tpConsecutive', ...BATCH_LIMITS.tpConsecutive, error: 'web.set.tpConsecutiveRange' },
] as const satisfies ReadonlyArray<{
  key: Exclude<keyof BatchSettings, 'firstCrackC'> & keyof SettingsForm;
  min: number;
  max: number;
  integer: boolean;
  error: MessageKey;
}>;

/** The one batch number that may be left empty (null). `undefined`: what is typed is not a valid one. */
export function firstCrackOf(text: string): number | null | undefined {
  if (text.trim() === '') return null;
  return numberIn(text, BATCH_LIMITS.firstCrackC.min, BATCH_LIMITS.firstCrackC.max) ?? undefined;
}

/** The SMTP port: digits only, within roastd's limits. */
export function smtpPortOf(text: string): number | null {
  const s = text.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= SMTP_PORT_LIMITS.min && n <= SMTP_PORT_LIMITS.max ? n : null;
}

/** The prefix as roastd stores it: trimmed and upper case. */
export const prefixOf = (text: string): string => text.trim().toUpperCase();

/** The fields in report order. */
export const FIELD_ORDER: ReadonlyArray<keyof SettingsForm> = [
  'locale',
  'name',
  'prefix',
  'address',
  'contact',
  'logo',
  'profile',
  'port',
  'defaultWeightKg',
  'dryEndC',
  'firstCrackC',
  'rorWindowSec',
  'tpRiseC',
  'tpConsecutive',
  'emailEnabled',
  'smtpHost',
  'smtpPort',
  'smtpSecure',
  'smtpUser',
  'from',
  'defaultTo',
  'managerTo',
  'password',
];

/**
 * What is wrong with the form, by field, with the limits roastd's config schema applies. The mail fields are checked only
 * when e-mail is on. The password is not here: whether it is needed depends on the saved settings (see buildPatch).
 */
export function validateForm(form: SettingsForm): FormErrors {
  const e: FormErrors = {};
  if (form.name.trim() === '') e.name = 'onb.nameRequired';
  if (!PREFIX_PATTERN.test(prefixOf(form.prefix))) e.prefix = 'onb.prefixInvalid';
  // Empty: "my roaster is not listed" was picked and its id not typed yet.
  if (form.profile.trim() === '') e.profile = 'web.set.profileRequired';
  if (form.profile !== SIMULATOR) {
    // `sim` belongs to the simulator; a real roaster on it would never open.
    const port = form.port.trim();
    if (port === '' || port === SIM_PORT) e.port = 'onb.portRequired';
  }
  for (const { key, min, max, integer, error } of BATCH_FIELDS) {
    if (numberIn(form[key], min, max, integer) === null) e[key] = error;
  }
  if (firstCrackOf(form.firstCrackC) === undefined) e.firstCrackC = 'web.set.firstCrackRange';
  if (form.emailEnabled) {
    if (form.smtpHost.trim() === '') e.smtpHost = 'onb.hostRequired';
    if (smtpPortOf(form.smtpPort) === null) e.smtpPort = 'onb.smtpPortInvalid';
    const from = form.from.trim();
    if (from === '') e.from = 'onb.fromRequired';
    else if (!isEmailAddress(from)) e.from = 'onb.err.email';
    const to = form.defaultTo.trim();
    if (to !== '' && !isEmailAddress(to)) e.defaultTo = 'onb.err.email';
    const manager = form.managerTo.trim();
    if (manager !== '' && !isEmailAddress(manager)) e.managerTo = 'onb.err.email';
  }
  return e;
}
