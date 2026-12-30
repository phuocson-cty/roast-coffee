import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { parse, stringify } from 'yaml';
import type { FailureReason } from '@roast/core';
import { needsPort, type MachineProfile } from '@roast/drivers';
import { isEmailAddress, passwordNeededAgain, type MailTarget, type PublicSettings, type SettingsPatch } from '@roast/protocol';
import { configSchema, SIM_PORT, describeIssues, finishConfig, type Config } from './config.js';
import { expandHome, isInside, MAX_LOGO_BYTES } from './paths.js';

/** A patch the config cannot accept. The message names the field, e.g. `roastery.prefix: …`. */
export class SettingsError extends Error {
  constructor(
    message: string,
    readonly reason?: FailureReason,
  ) {
    super(message);
  }
}

const LOGO_EXTENSIONS = ['.png', '.jpg', '.jpeg'];

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The settings clients may see. The SMTP password never leaves roastd; only whether one is set. */
export function publicSettings(c: Config): PublicSettings {
  return {
    locale: c.locale,
    roastery: c.roastery ? { ...c.roastery } : null,
    machine: { profile: c.machine.profile, port: c.machine.port },
    batch: { ...c.batch },
    smtp: c.smtp
      ? {
          host: c.smtp.host,
          port: c.smtp.port,
          secure: c.smtp.secure,
          user: c.smtp.user,
          from: c.smtp.from,
          ...(c.smtp.defaultTo !== undefined ? { defaultTo: c.smtp.defaultTo } : {}),
          ...(c.smtp.managerTo ? { managerTo: c.smtp.managerTo } : {}),
        }
      : null,
    smtpPasswordSet: !!c.smtp?.password,
  };
}

/** Sets the defined fields of `values` on `raw[key]`, creating the section when it is missing. */
function mergeSection(raw: Record<string, unknown>, key: string, values: object | undefined): void {
  const defined = Object.entries(values ?? {}).filter(([, v]) => v !== undefined);
  if (defined.length === 0) return;
  const current = raw[key];
  raw[key] = { ...(isPlainObject(current) ? current : {}), ...Object.fromEntries(defined) };
}

/** A logo must be a small image that lives in the logo folder, so a client cannot point roastd at any file on disk. */
function checkLogo(logo: string, logoDir: string): void {
  const bad = (why: string) => new SettingsError(`roastery.logo: ${why}`);
  const file = resolve(expandHome(logo));
  if (!LOGO_EXTENSIONS.includes(extname(file).toLowerCase())) throw bad('must be a .png, .jpg or .jpeg image');
  const dir = resolve(logoDir);
  const where = `must be inside the logo folder ${dir}`;
  if (!isInside(dir, file)) throw bad(where);
  let real: string;
  try {
    real = realpathSync(file);
    if (!isInside(realpathSync(dir), real)) throw bad(where); // a link out of the folder
  } catch (e) {
    if (e instanceof SettingsError) throw e;
    throw bad(`file not found: ${file}`);
  }
  // The name is the client's; what gets read and emailed is the target, so judge the target.
  if (!LOGO_EXTENSIONS.includes(extname(real).toLowerCase())) throw bad('must be a .png, .jpg or .jpeg image');
  const st = statSync(real);
  if (!st.isFile()) throw bad(`not a file: ${file}`);
  if (st.size > MAX_LOGO_BYTES) throw bad('must be at most 1 MB');
}

/** The top-level keys that setup collects; resetSetup removes them. The SMTP password lives inside `smtp`. */
const SETUP_KEYS = ['roastery', 'machine', 'batch', 'smtp', 'locale'] as const;

/**
 * Removes the setup information (language, roastery, machine, batch thresholds, e-mail with its saved password) from the raw
 * YAML of `file`, so the built-in defaults apply again. Every other key stays as written. Written atomically with mode 600
 * like applyPatch; a missing file stays missing. Throws SettingsError and leaves the file untouched when it is not a YAML mapping.
 */
export function resetSetup(file: string): void {
  if (!existsSync(file)) return;
  const raw = { ...readMapping(file) };
  for (const key of SETUP_KEYS) delete raw[key];
  writeAtomic(file, raw);
}

/** The file's YAML. A parse error quotes the offending lines, which can hold the SMTP password, so it is replaced. */
function readRaw(file: string): unknown {
  if (!existsSync(file)) return {};
  try {
    return parse(readFileSync(file, 'utf8')) ?? {};
  } catch {
    throw new SettingsError(`${basename(file)} is not valid YAML; fix it on the Pi`);
  }
}

/** The file's top-level YAML mapping (empty when the file is missing). Throws SettingsError when it is not a mapping. */
function readMapping(file: string): Record<string, unknown> {
  const loaded = readRaw(file);
  if (!isPlainObject(loaded)) throw new SettingsError(`${basename(file)} is not a YAML mapping`);
  return loaded;
}

/** Writes `raw` as YAML: to a tmp file with mode 600, then renamed over `file`, so a reader never sees half a file. The file holds the SMTP password. */
function writeAtomic(file: string, raw: Record<string, unknown>): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, stringify(raw), { mode: 0o600 });
  chmodSync(tmp, 0o600); // writeFileSync keeps the mode of a leftover tmp file
  renameSync(tmp, file);
}

/** Whether the saved password may not follow the patch (see passwordNeededAgain), for the raw sections of the file. */
function mailServerChanged(saved: unknown, merged: unknown): boolean {
  if (!isPlainObject(saved) || !isPlainObject(merged)) return true;
  const target = (m: Record<string, unknown>): MailTarget => ({ host: m.host, port: m.port, user: m.user, secure: m.secure });
  return passwordNeededAgain(target(saved), target(merged), !!saved.password);
}

/**
 * Merges `patch` into the raw YAML of `file` (so unknown keys and `~` paths stay as written),
 * validates the result, writes it back atomically with mode 600, and returns the parsed config.
 * Throws SettingsError, naming the field, and leaves the file untouched when the patch is invalid.
 */
export function applyPatch(file: string, patch: SettingsPatch, ctx: { profiles: MachineProfile[]; logoDir: string }): Config {
  const loaded = readMapping(file);
  const raw: Record<string, unknown> = { ...loaded };

  if (patch.locale !== undefined) raw.locale = patch.locale;
  mergeSection(raw, 'roastery', patch.roastery);
  mergeSection(raw, 'machine', patch.machine);
  mergeSection(raw, 'batch', patch.batch);
  // An emptied first crack temperature removes the key.
  if (patch.batch?.firstCrackC === null && isPlainObject(raw.batch)) {
    const { firstCrackC: _cleared, ...rest } = raw.batch;
    raw.batch = rest;
  }
  if (patch.smtp === null) delete raw.smtp;
  else {
    mergeSection(raw, 'smtp', patch.smtp);
    if (patch.smtpPassword !== undefined) mergeSection(raw, 'smtp', { password: patch.smtpPassword });
    // An empty manager address removes the key.
    if (patch.smtp?.managerTo === '' && isPlainObject(raw.smtp)) {
      const { managerTo: _cleared, ...rest } = raw.smtp;
      raw.smtp = rest;
    }
  }

  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    const prefix = parsed.error.issues.some((i) => i.path.join('.') === 'roastery.prefix');
    throw new SettingsError(describeIssues(parsed.error), prefix ? 'bad_prefix' : undefined);
  }
  const config = finishConfig(parsed.data);
  // Loading tolerates a bad stored from; a patch that touches smtp may not leave one behind.
  if (isPlainObject(patch.smtp) && config.smtp && !isEmailAddress(config.smtp.from)) {
    throw new SettingsError('smtp.from: must be one email address, without a display name');
  }
  const manager = isPlainObject(patch.smtp) ? patch.smtp.managerTo : undefined;
  if (manager && !isEmailAddress(manager)) throw new SettingsError('smtp.managerTo: must be one email address');

  if (patch.machine?.profile !== undefined && !ctx.profiles.some((p) => p.id === config.machine.profile)) {
    const known = ctx.profiles.map((p) => p.id).join(', ');
    throw new SettingsError(`machine.profile: unknown profile "${config.machine.profile}" (known: ${known})`, 'unknown_profile');
  }
  // Only when the roaster is being chosen: a file that is already wrong must not block every other setting.
  const chosen = ctx.profiles.find((p) => p.id === config.machine.profile);
  if (patch.machine !== undefined && chosen && needsPort(chosen.driver) && config.machine.port === SIM_PORT) {
    throw new SettingsError('machine.port: this roaster needs the port it is plugged into', 'port_required');
  }
  if (patch.roastery?.logo !== undefined) checkLogo(patch.roastery.logo, ctx.logoDir);
  if (isPlainObject(patch.smtp) && patch.smtpPassword === undefined && mailServerChanged(loaded.smtp, raw.smtp)) {
    throw new SettingsError('smtpPassword: required when the mail server changes', 'smtp_password_required');
  }

  mkdirSync(dirname(file), { recursive: true });
  writeAtomic(file, raw);
  return config;
}
