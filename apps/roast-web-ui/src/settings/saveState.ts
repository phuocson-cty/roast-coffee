import type { MessageKey } from '@roast/i18n';
import type { PublicSettings, SettingsPatch } from '@roast/protocol/browser';
import { FIELD_ORDER, formFromSettings, validateForm, type SettingsForm } from './form';
import { buildPatch } from './patch';

export type SaveState =
  | { kind: 'clean' }
  | { kind: 'blocked'; error: keyof SettingsForm | 'password'; key: MessageKey }
  | { kind: 'ready'; patch: SettingsPatch };

/** Whether the form differs from the settings it was made from (a typed password counts). */
export function formDirty(original: PublicSettings, form: SettingsForm): boolean {
  const base = formFromSettings(original);
  return FIELD_ORDER.some((k) => form[k] !== base[k]);
}

/**
 * What the Save button may do. After a reset (no roastery yet) nothing saves until the roastery name and prefix are valid:
 * the setup is not complete without them, and the form says which field is missing. Otherwise `buildPatch` decides.
 */
export function saveState(original: PublicSettings, form: SettingsForm): SaveState {
  if (original.roastery === null) {
    const errors = validateForm(form);
    if (errors.name) return { kind: 'blocked', error: 'name', key: errors.name };
    if (errors.prefix) return { kind: 'blocked', error: 'prefix', key: errors.prefix };
  }
  const built = buildPatch(original, form);
  if ('error' in built) return { kind: 'blocked', error: built.error, key: built.key };
  return Object.keys(built.patch).length === 0 ? { kind: 'clean' } : { kind: 'ready', patch: built.patch };
}

/**
 * Whether a new settings object replaces the form. What a save or reset stored always does. A reload does only when the form
 * has no edits, judged against the settings the form was made from (`base`), not the incoming ones: settings changed
 * elsewhere must not make a clean form look edited.
 */
export function shouldAdopt(from: 'load' | 'write', base: PublicSettings | null, form: SettingsForm | null): boolean {
  if (from === 'write' || base === null || form === null) return true;
  return !formDirty(base, form);
}

/**
 * The form after the answer of a save: every field comes from what roastd stored (`fresh`), except one the operator typed
 * over after the save started (`current` differs from `sent`, the form as it was sent), which keeps the typed text.
 */
export function mergeAfterSave(fresh: SettingsForm, sent: SettingsForm, current: SettingsForm): SettingsForm {
  const out: SettingsForm = { ...fresh };
  const keep = <K extends keyof SettingsForm>(k: K): void => {
    out[k] = current[k];
  };
  for (const k of FIELD_ORDER) {
    if (current[k] !== sent[k]) keep(k);
  }
  return out;
}

const MAIL_FIELDS = ['emailEnabled', 'smtpHost', 'smtpPort', 'smtpSecure', 'smtpUser', 'from', 'defaultTo', 'managerTo', 'password'] as const;

/** Whether the e-mail part of the form differs from the saved settings: the test e-mail would not use what is on screen. */
export function mailDirty(original: PublicSettings, form: SettingsForm): boolean {
  const base = formFromSettings(original);
  return MAIL_FIELDS.some((k) => form[k] !== base[k]);
}
