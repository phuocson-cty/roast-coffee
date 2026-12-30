import { isLocale, type MessageKey } from '@roast/i18n';
import { passwordNeededAgain, type PublicSettings, type RoasteryInfo, type SettingsPatch, type SmtpSettings } from '@roast/protocol/browser';
import {
  BATCH_FIELDS,
  FIELD_ORDER,
  firstCrackOf,
  SIMULATOR,
  SIM_PORT,
  formFromSettings,
  numberIn,
  prefixOf,
  smtpPortOf,
  validateForm,
  type SettingsForm,
} from './form';
import { GMAIL } from './prefix';

export type PatchResult = { patch: SettingsPatch } | { error: keyof SettingsForm | 'password'; key: MessageKey };

/**
 * The app password as the mail server needs it.
 * Google shows an app password in groups of four, so for the Gmail host every space goes; any other server gets exactly
 * what was typed. Nothing but spaces counts as empty.
 */
function passwordOf(form: SettingsForm): string {
  const typed = form.smtpHost.trim().toLowerCase() === GMAIL.host ? form.password.replace(/\s/g, '') : form.password;
  return typed.trim() === '' ? '' : typed;
}

/** Every helper below skips a field whose text is exactly what formFromSettings made of the saved value (`base`), so an untouched form is `{}`. */
type Base = SettingsForm;

function roasteryPatch(original: PublicSettings, form: SettingsForm, base: Base): Partial<RoasteryInfo> {
  const o = original.roastery;
  const out: Partial<RoasteryInfo> = {};
  if (form.name !== base.name) {
    const name = form.name.trim();
    if (name !== (o?.name ?? '')) out.name = name;
  }
  if (form.prefix !== base.prefix) {
    const prefix = prefixOf(form.prefix);
    if (prefix !== (o?.prefix ?? '')) out.prefix = prefix;
  }
  // An address or contact that was cleared is sent empty; roastd stores the empty text.
  if (form.address !== base.address) {
    const address = form.address.trim();
    if (address !== (o?.address ?? '')) out.address = address;
  }
  if (form.contact !== base.contact) {
    const contact = form.contact.trim();
    if (contact !== (o?.contact ?? '')) out.contact = contact;
  }
  // roastd cannot unset a logo (an empty path is refused), so a cleared field sends nothing.
  if (form.logo !== base.logo) {
    const logo = form.logo.trim();
    if (logo !== '' && logo !== (o?.logo ?? '')) out.logo = logo;
  }
  return out;
}

function machinePatch(original: PublicSettings, form: SettingsForm, base: Base): Partial<PublicSettings['machine']> {
  const out: Partial<PublicSettings['machine']> = {};
  const profile = form.profile.trim();
  if (form.profile !== base.profile && profile !== '' && profile !== original.machine.profile) out.profile = profile;
  // The simulator has no port; `sim` is forced whatever the port field still holds.
  if (profile === SIMULATOR) {
    if (original.machine.port !== SIM_PORT) out.port = SIM_PORT;
  } else if (form.port !== base.port) {
    const port = form.port.trim();
    if (port !== '' && port !== original.machine.port) out.port = port;
  }
  return out;
}

function batchPatch(original: PublicSettings, form: SettingsForm, base: Base): NonNullable<SettingsPatch['batch']> {
  const out: NonNullable<SettingsPatch['batch']> = {};
  for (const { key, min, max, integer } of BATCH_FIELDS) {
    if (form[key] === base[key]) continue;
    const n = numberIn(form[key], min, max, integer);
    if (n !== null && n !== original.batch[key]) out[key] = n;
  }
  if (form.firstCrackC !== base.firstCrackC) {
    const c = firstCrackOf(form.firstCrackC);
    if (c !== undefined && c !== (original.batch.firstCrackC ?? null)) out.firstCrackC = c;
  }
  return out;
}

function smtpPatch(original: PublicSettings, form: SettingsForm, base: Base): Partial<SmtpSettings> {
  const o = original.smtp;
  const to = form.defaultTo.trim();
  const manager = form.managerTo.trim();
  if (o === null) {
    // A new mail block needs every field; roastd's schema has no defaults for them.
    const port = smtpPortOf(form.smtpPort);
    if (port === null) return {};
    return {
      host: form.smtpHost.trim(),
      port,
      secure: form.smtpSecure,
      user: form.smtpUser.trim(),
      from: form.from.trim(),
      ...(to !== '' ? { defaultTo: to } : {}),
      ...(manager !== '' ? { managerTo: manager } : {}),
    };
  }
  const out: Partial<SmtpSettings> = {};
  if (form.smtpHost !== base.smtpHost && form.smtpHost.trim() !== o.host) out.host = form.smtpHost.trim();
  if (form.smtpPort !== base.smtpPort) {
    const port = smtpPortOf(form.smtpPort);
    if (port !== null && port !== o.port) out.port = port;
  }
  if (form.smtpSecure !== o.secure) out.secure = form.smtpSecure;
  if (form.smtpUser !== base.smtpUser && form.smtpUser.trim() !== o.user) out.user = form.smtpUser.trim();
  if (form.from !== base.from && form.from.trim() !== o.from) out.from = form.from.trim();
  // roastd cannot unset the default recipient (an empty address is refused), so a cleared field sends nothing.
  if (form.defaultTo !== base.defaultTo && to !== '' && to !== (o.defaultTo ?? '')) out.defaultTo = to;
  // This one can be cleared: an empty address turns the automatic report off.
  if (form.managerTo !== base.managerTo && manager !== (o.managerTo ?? '')) out.managerTo = manager;
  return out;
}

const ROASTERY_FIELDS = ['name', 'prefix', 'address', 'contact', 'logo'] as const;
const SMTP_FIELDS = ['smtpHost', 'smtpPort', 'smtpSecure', 'smtpUser', 'from', 'defaultTo', 'managerTo'] as const;

/**
 * The patch that turns `original` into what the form says: only what differs, so a form nobody touched gives `{}` and an
 * unchanged machine causes no roastd restart.
 *
 * Only what is sent can block: a bad value in a field the operator did not touch (roastd tolerates a stored display-name
 * `from` or a default recipient saved unchecked by an older version) does not stop another change. The exception is `from`, which roastd
 * re-checks whenever an smtp block is written. The first blocking field is reported, in form order.
 *
 * The password rule is roastd's own (`passwordNeededAgain`). A mail change that does not need it keeps the saved password:
 * an empty field sends no `smtpPassword`, so it can never clear the saved one.
 */
export function buildPatch(original: PublicSettings, form: SettingsForm): PatchResult {
  const base = formFromSettings(original);
  const o = original.smtp;
  const changed = (k: keyof SettingsForm): boolean => form[k] !== base[k];

  // The mail block goes out when e-mail is newly on or any of its fields changed.
  const smtpSent = form.emailEnabled && (o === null || SMTP_FIELDS.some(changed));
  const roasteryFirst = original.roastery === null && ROASTERY_FIELDS.some(changed);
  const blocks = (field: keyof SettingsForm): boolean => {
    if (changed(field)) return true;
    switch (field) {
      case 'from':
        return smtpSent;
      case 'name':
      case 'prefix':
        return roasteryFirst; // the first roastery needs both
      case 'port':
        return changed('profile'); // a new real profile needs its port
      case 'smtpHost':
      case 'smtpPort':
      case 'smtpSecure':
      case 'smtpUser':
      case 'defaultTo':
      case 'managerTo':
        return form.emailEnabled && o === null; // a new block sends every field
      default:
        return false;
    }
  };
  const errors = validateForm(form);
  for (const field of FIELD_ORDER) {
    const key = errors[field];
    if (key !== undefined && blocks(field)) return { error: field, key };
  }

  const patch: SettingsPatch = {};
  if (isLocale(form.locale) && form.locale !== original.locale) patch.locale = form.locale;
  const roastery = roasteryPatch(original, form, base);
  if (Object.keys(roastery).length > 0) patch.roastery = roastery;
  const machine = machinePatch(original, form, base);
  if (Object.keys(machine).length > 0) patch.machine = machine;
  const batch = batchPatch(original, form, base);
  if (Object.keys(batch).length > 0) patch.batch = batch;

  if (!form.emailEnabled) {
    if (o !== null) patch.smtp = null;
    return { patch };
  }
  const smtp = smtpPatch(original, form, base);
  const password = passwordOf(form);
  if (Object.keys(smtp).length > 0) {
    // With no saved block every field is in `smtp`; otherwise only what changed, over the saved values.
    const next = { host: '', port: 0, user: '', secure: false, ...o, ...smtp };
    if (passwordNeededAgain(o, next, original.smtpPasswordSet) && password === '') return { error: 'password', key: 'onb.passwordRequired' };
    patch.smtp = smtp;
  }
  if (password !== '') patch.smtpPassword = password;
  return { patch };
}
