import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse, YAMLParseError } from 'yaml';
import { z } from 'zod';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@roast/i18n';
import {
  BATCH_LIMITS,
  defaultSocketPath,
  isEmailAddress,
  PREFIX_PATTERN,
  SMTP_PORT_LIMITS,
  type BatchSettings,
  type RoasteryInfo,
  type SmtpSettings,
} from '@roast/protocol';
import { expandHome } from './paths.js';

export interface Config {
  locale: Locale;
  machine: { profile: string; port: string };
  roastery?: RoasteryInfo;
  batch: BatchSettings;
  /** false: roastd never ends or starts a batch by itself. Set in config.yaml only. */
  autoChangeover?: boolean;
  smtp?: SmtpSettings & { password?: string };
  paths: { dataDir: string; logsDir: string; backupsDir: string; socket: string };
}

/** The port of the simulator, which reaches no machine. */
export const SIM_PORT = 'sim';

const path = z.string().min(1).transform(expandHome);

const limited = ({ min, max, integer }: { min: number; max: number; integer: boolean }) =>
  (integer ? z.number().int() : z.number()).min(min).max(max);

export const configSchema = z.object({
  // Any string here: a language this version does not know must not stop roastd (finishConfig, loadConfigWithWarnings).
  locale: z.string().default(DEFAULT_LOCALE),
  machine: z
    .object({ profile: z.string().min(1).default('simulator'), port: z.string().min(1).default(SIM_PORT) })
    .prefault({}),
  roastery: z
    .object({
      name: z.string().min(1),
      prefix: z.string().regex(PREFIX_PATTERN),
      address: z.string().optional(),
      contact: z.string().optional(),
      logo: path.optional(),
    })
    .optional(),
  batch: z
    .object({
      defaultWeightKg: limited(BATCH_LIMITS.defaultWeightKg).default(15),
      dryEndC: limited(BATCH_LIMITS.dryEndC).default(150),
      firstCrackC: limited(BATCH_LIMITS.firstCrackC).optional(),
      rorWindowSec: limited(BATCH_LIMITS.rorWindowSec).default(30),
      tpRiseC: limited(BATCH_LIMITS.tpRiseC).default(1.0),
      tpConsecutive: limited(BATCH_LIMITS.tpConsecutive).default(5),
    })
    .prefault({}),
  autoChangeover: z.boolean().optional(),
  smtp: z
    .object({
      host: z.string().min(1),
      port: z.number().int().min(SMTP_PORT_LIMITS.min).max(SMTP_PORT_LIMITS.max),
      secure: z.boolean(),
      user: z.string(),
      // Not checked here: a deployed file may hold a display name. Loading warns, email stays off, and every write checks it.
      from: z.string(),
      defaultTo: z.string().min(1).optional(),
      // Who gets every roast report by itself; absent or empty: nobody.
      managerTo: z.string().optional(),
      password: z.string().optional(),
    })
    .optional(),
  paths: z
    .object({
      dataDir: path.default(join(homedir(), '.local', 'share', 'roastd')),
      logsDir: path.default(join(homedir(), 'roast-logs')),
      backupsDir: path.default(join(homedir(), 'roast-backups')),
      socket: z.string().min(1).optional(),
    })
    .prefault({}),
});

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Dotted paths of keys present in the raw file that the schema stripped from the parsed result. */
function unknownKeys(raw: unknown, parsed: unknown, prefix = ''): string[] {
  if (!isPlainObject(raw) || !isPlainObject(parsed)) return [];
  return Object.keys(raw).flatMap((k) =>
    k in parsed ? unknownKeys(raw[k], parsed[k], `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

/** Fills in the socket default, replaces an unknown language and types the parsed result. */
export function finishConfig(data: z.output<typeof configSchema>): Config {
  const locale = isLocale(data.locale) ? data.locale : DEFAULT_LOCALE;
  return { ...data, locale, paths: { ...data.paths, socket: data.paths.socket ?? defaultSocketPath() } } as Config;
}

/** Zod issues as `path: message`, joined, so an error names the field. */
export function describeIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
}

/** Reads config.yaml; a missing file yields defaults. Throws naming the invalid field. */
export function loadConfig(file: string): Config {
  return loadConfigWithWarnings(file).config;
}

/**
 * The file's YAML. A parse error quotes the offending line, which can hold the SMTP password, and the daemon prints the
 * error to the journal: it is replaced by one that names only the line and column.
 */
function readYaml(file: string): unknown {
  if (!existsSync(file)) return {};
  const text = readFileSync(file, 'utf8');
  try {
    return parse(text) ?? {};
  } catch (e) {
    const at = e instanceof YAMLParseError && e.linePos ? ` at line ${e.linePos[0].line}, column ${e.linePos[0].col}` : '';
    throw new Error(`invalid config ${file}: not valid YAML${at}`);
  }
}

export const SMTP_FROM_WARNING = 'smtp.from is not a bare email address; email is off until it is fixed in the web Settings tab';

/** Like loadConfig, and lists what the file got wrong without failing: keys it ignored (a misspelt key falls back to its default) and a smtp.from that is not a bare address. */
export function loadConfigWithWarnings(file: string): { config: Config; warnings: string[] } {
  const raw = readYaml(file);
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`invalid config ${file}: ${describeIssues(parsed.error)}`);
  const warnings = unknownKeys(raw, parsed.data).map((k) => `unknown key ${k}`);
  if (parsed.data.smtp && !isEmailAddress(parsed.data.smtp.from)) warnings.push(SMTP_FROM_WARNING);
  if (!isLocale(parsed.data.locale)) warnings.push(`unknown language ${parsed.data.locale}: using ${DEFAULT_LOCALE}`);
  return { config: finishConfig(parsed.data), warnings };
}

export function batchPrefix(c: Config): string {
  return c.roastery?.prefix ?? 'PS';
}
