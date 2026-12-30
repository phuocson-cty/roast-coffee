import { LOCALES, type Locale } from '@roast/i18n';
import { z } from 'zod';
import { BATCH_KG, LOT_MAX, NOTE_MAX, OPERATOR_MAX } from './commandRules.js';
import type {
  BatchMeta,
  BatchSummary,
  Coffee,
  ErrorCode,
  FailureReason,
  MarkType,
  Phase,
  PlanItem,
  RoastEvent,
  Sample,
  SessionState,
  Species,
} from '@roast/core';

export const PROTOCOL_VERSION = 5;

export type RoasteryInfo = { name: string; prefix: string; address?: string; contact?: string; logo?: string };
export type BatchSettings = {
  defaultWeightKg: number;
  dryEndC: number;
  /** The bean temperature first crack usually comes at, for the spoken notice about a minute before it. Absent: no notice. */
  firstCrackC?: number;
  rorWindowSec: number;
  tpRiseC: number;
  tpConsecutive: number;
};
export type SmtpSettings = { host: string; port: number; secure: boolean; user: string; from: string; defaultTo?: string; managerTo?: string };

/** Settings as clients see them: never includes the SMTP password. */
export type PublicSettings = {
  locale: Locale;
  roastery: RoasteryInfo | null;
  machine: { profile: string; port: string };
  batch: BatchSettings;
  smtp: SmtpSettings | null;
  smtpPasswordSet: boolean;
};

/** A partial update: only the fields present change. `smtp: null` removes the SMTP block. */
export type SettingsPatch = {
  locale?: Locale;
  roastery?: Partial<RoasteryInfo>;
  machine?: Partial<{ profile: string; port: string }>;
  /** `firstCrackC: null` removes it. */
  batch?: Partial<Omit<BatchSettings, 'firstCrackC'>> & { firstCrackC?: number | null };
  smtp?: Partial<SmtpSettings> | null;
  smtpPassword?: string;
};

export type DeviceStatus = {
  status: 'ok' | 'no_signal' | 'disconnected';
  driver: string;
  profile: string;
  port: string;
  lastReadingAt: number | null;
};

/** One temperature channel of the machine profile. `chart: false`: shown as a number only, not drawn. */
export type ChannelInfo = { name: string; label: string; chart: boolean };

/** A live reading as broadcast each second. `t` is null when no batch is running. `extra`: other channels the driver reads. */
export type LiveSample = {
  at: number;
  t: number | null;
  bt: number | null;
  et: number | null;
  ror: number | null;
  extra?: Record<string, number | null>;
};

/** A serial port roastd found. `path` is what `machine.port` takes. */
export type PortInfo = { path: string; vid?: string; pid?: string; label: string };

/** The `list_machines` result: the machine profiles roastd knows and the serial ports it sees. */
export type MachinesResult = {
  profiles: Array<{ id: string; name: string; manufacturer: string }>;
  ports: PortInfo[];
};

export type Command =
  | { cmd: 'start_batch'; lot: string; weightKg: number; species?: Species }
  | { cmd: 'mark'; event: MarkType }
  | { cmd: 'gas_air'; gas?: number; air?: number; text: string }
  | { cmd: 'note'; text: string }
  | { cmd: 'drop' }
  | { cmd: 'abort' }
  | { cmd: 'dismiss_summary' }
  | { cmd: 'set_roasted_weight'; batchId: string; kg: number }
  /** Edits what the operator named a batch, whatever its state. `weightKg` is the GREEN (input) weight; the roasted one is `set_roasted_weight`. At least one field. */
  | { cmd: 'update_batch'; batchId: string; lot?: string; species?: Species | null; weightKg?: number }
  /** Moves or adds a mark at `t` seconds after Charge, or takes it away (`t` null). A running batch or a dropped one. The temperature comes from the curve. */
  | { cmd: 'set_mark'; batchId: string; event: MarkType; t: number | null }
  /** Moves the Drop of a finished batch along its recorded curve. */
  | { cmd: 'set_drop'; batchId: string; t: number }
  /** Answers what roastd did by itself between two batches (`Snapshot.changeover`): right; not so; or these times instead. */
  | { cmd: 'changeover'; action: 'confirm' | 'reject' }
  | { cmd: 'changeover'; action: 'adjust'; dropT: number; chargeT: number }
  /** The coffees of the day. `add`: `count` more batches (next, or at the end). `set`: what is left of a line, or its weight. */
  | { cmd: 'plan'; action: 'add'; lot: string; species: Species | null; weightKg: number; count: number; next: boolean }
  | { cmd: 'plan'; action: 'set'; id: string; left?: number; weightKg?: number }
  | { cmd: 'plan'; action: 'remove' | 'next'; id: string }
  /** `start`: from now on every batch starts by itself, the first one too. `end`: no longer; a batch whose beans have left is dropped. */
  | { cmd: 'day'; action: 'start' | 'end' }
  | { cmd: 'set_overlay'; batchId: string | null }
  | { cmd: 'list_batches'; limit?: number }
  | { cmd: 'get_batch'; batchId: string }
  | { cmd: 'get_settings' }
  | { cmd: 'list_machines' }
  | { cmd: 'update_settings'; patch: SettingsPatch }
  | { cmd: 'reset_settings' }
  // `locale`: the language of the mail; without it, the roastery's.
  | { cmd: 'email'; batchId: string; to: string; locale?: Locale }
  /** One mail about several batches: the report of a roast day. */
  | { cmd: 'email_day'; batchIds: string[]; to: string; locale?: Locale }
  | { cmd: 'test_email'; to: string; locale?: Locale };

/**
 * The commands that read or change the settings or send mail from the roastery's address. The web bridge refuses them until
 * the connection has entered the PIN, and the browser app asks for the PIN before it sends them. Browser-safe.
 */
export const PIN_GATED_COMMANDS: ReadonlySet<Command['cmd']> = new Set<Command['cmd']>([
  'email',
  'email_day',
  'test_email',
  'get_settings',
  'list_machines',
  'update_settings',
  'reset_settings',
]);

/** The `update_settings` and `reset_settings` result. `restartRequired`: roastd restarts at the next idle moment to apply the change. */
export type UpdateSettingsResult = { settings: PublicSettings; restartRequired: boolean };

export type ClientMessage =
  | { type: 'hello'; protocolVersion: number; client: string; user: string; operator?: string }
  | { type: 'cmd'; id: string; body: Command };

/** What roastd saw of the change from one batch to the next. Times are seconds since the Charge of the batch that ends. */
export type Changeover =
  /** The beans of the running batch seem to have left. Drop will take this time; the next beans end the batch by themselves. */
  | { kind: 'out'; t: number; bt: number }
  /** The next batch was started from the curve. `rejoin`: roastd ended the one before it too, so `reject` puts them back together. */
  | { kind: 'swapped'; prevId: string; dropT: number; dropBt: number | null; chargeT: number; chargeBt: number | null; rejoin: boolean; limits: { lo: number; hi: number } };

export interface Snapshot {
  state: SessionState;
  phase: Phase;
  device: DeviceStatus;
  batch: BatchMeta | null;
  samples: Sample[];
  events: RoastEvent[];
  preview: LiveSample[];
  overlay: { batchId: string; samples: Sample[] } | null;
  /** What the next Charge starts with: the last named lot, its species and weight (`species` null: none said). */
  defaults: { lot: string; weightKg: number; species: Species | null };
  clockSynced: boolean;
  locale: Locale;
  setupComplete: boolean;
  summary: BatchSummary | null;
  /** `ready`: smtp is configured and a password is saved. `queued`: mails still waiting to go. */
  email: { ready: boolean; defaultTo: string | null; queued: number };
  /** The channels the machine profile reads, BT and ET among them, so a client can show one that has no value. */
  channels: ChannelInfo[];
  /** `batch.firstCrackC` of the settings; null: not set. */
  firstCrackC: number | null;
  /** The bean temperature at which this roastd marks Dry End. */
  dryEndC: number;
  /** Absent or null: nothing to say about it. */
  changeover?: Changeover | null;
  /** The coffees of the day in order, and which goes next (null: nothing is left). */
  plan?: { items: PlanItem[]; nextId: string | null };
  /** The roast day that is under way. */
  day?: { at: number; operator: string } | null;
  /** The coffees roasted lately, newest first, to pick from. */
  recentCoffees?: Coffee[];
  /** What went wrong while roastd started, in English. */
  warnings: string[];
}

/** One row of the `list_batches` result. */
export type BatchListItem = BatchMeta & { summary: BatchSummary | null };

/** The `set_mark` result: each mark that changed (a correction can fill in or take away a second one), and who did it. */
export type SetMarkResult = {
  by: string;
  changes: Array<{ type: MarkType; from: RoastEvent | null; to: RoastEvent | null }>;
};

/** The `get_batch` result. */
export type BatchData = { meta: BatchMeta; samples: Sample[]; events: RoastEvent[]; summary: BatchSummary | null };

/** The progress of one queued mail, pushed as `{ type: 'email_status' } & EmailStatus`. */
export type EmailStatus = {
  outboxId: number;
  batchId: string;
  to: string;
  status: 'sending' | 'sent' | 'retrying' | 'failed';
  error?: string;
  nextAt?: number;
};

export type ServerMessage =
  | { type: 'welcome'; protocolVersion: number; server: 'roastd'; version: string }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'tick'; sample: LiveSample; state: SessionState; phase: Phase; dtr: number | null; device: DeviceStatus }
  | { type: 'event'; event: RoastEvent; replaced: RoastEvent | null }
  | { type: 'state'; state: SessionState; phase: Phase; batch: BatchMeta | null; summary: BatchSummary | null }
  | ({ type: 'email_status' } & EmailStatus)
  | { type: 'result'; id: string; ok: true; data?: unknown }
  | { type: 'result'; id: string; ok: false; code: ErrorCode; message: string; reason?: FailureReason }
  | { type: 'error'; code: 'BAD_REQUEST' | 'HELLO_TIMEOUT' | 'PROTOCOL_VERSION' | 'LINE_TOO_LONG'; message: string };

const EMAIL_ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

/** One address, at most 254 characters: no list, no display name, no spaces. */
export const isEmailAddress = (s: string): boolean => s.length <= 254 && EMAIL_ADDRESS.test(s);

const mailLocale = z.enum(LOCALES).optional();
const emailTo = z.string().refine(isEmailAddress, 'not a valid email address');
const batchId = z.string().min(1).max(64);
const kg = z.number().min(BATCH_KG.min).max(BATCH_KG.max);
const text = z.string().max(NOTE_MAX);
/** Batches of one coffee on the plan. */
const planCount = z.number().int().min(0).max(99);
const speciesField = z.enum(['robusta', 'arabica', 'liberica']);

const short = z.string().max(500);
const smtpFields = {
  host: z.string().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  user: z.string().max(200),
  from: z.string().min(1).max(200),
  defaultTo: z.string().min(1).max(200),
  // Empty is a value here: it turns the automatic report off.
  managerTo: z.string().max(200),
};

/** Strict at every level: an unknown field is rejected, and the error names its path. Value ranges are checked by roastd's config schema. */
const settingsPatchSchema = z
  .object({
    locale: z.enum(LOCALES).optional(),
    roastery: z
      .object({
        name: short.min(1).optional(),
        prefix: short.optional(),
        address: short.optional(),
        contact: short.optional(),
        logo: short.min(1).optional(),
      })
      .strict()
      .optional(),
    machine: z.object({ profile: short.min(1).optional(), port: short.min(1).optional() }).strict().optional(),
    batch: z
      .object({
        defaultWeightKg: z.number().optional(),
        dryEndC: z.number().optional(),
        firstCrackC: z.number().nullable().optional(),
        rorWindowSec: z.number().optional(),
        tpRiseC: z.number().optional(),
        tpConsecutive: z.number().optional(),
      })
      .strict()
      .optional(),
    smtp: z
      .object({
        host: smtpFields.host.optional(),
        port: smtpFields.port.optional(),
        secure: smtpFields.secure.optional(),
        user: smtpFields.user.optional(),
        from: smtpFields.from.optional(),
        defaultTo: smtpFields.defaultTo.optional(),
        managerTo: smtpFields.managerTo.optional(),
      })
      .strict()
      .nullable()
      .optional(),
    smtpPassword: z.string().max(500).optional(),
  })
  .strict();

const commandSchema = z.discriminatedUnion('cmd', [
  z.object({
    cmd: z.literal('start_batch'),
    lot: z.string().trim().min(1).max(LOT_MAX),
    weightKg: kg,
    species: speciesField.optional(),
  }),
  z.object({ cmd: z.literal('mark'), event: z.enum(['TP', 'DRY_END', 'FC', 'SC']) }),
  z.object({
    cmd: z.literal('gas_air'),
    gas: z.number().min(0).max(1000).optional(),
    air: z.number().min(0).max(1000).optional(),
    text,
  }),
  z.object({ cmd: z.literal('note'), text: text.min(1) }),
  z.object({ cmd: z.literal('drop') }),
  z.object({ cmd: z.literal('abort') }),
  z.object({ cmd: z.literal('dismiss_summary') }),
  z.object({ cmd: z.literal('set_roasted_weight'), batchId, kg }),
  z
    .object({
      cmd: z.literal('update_batch'),
      batchId,
      lot: z.string().trim().min(1).max(LOT_MAX).optional(),
      species: speciesField.nullable().optional(),
      weightKg: kg.optional(),
    })
    .refine((c) => c.lot !== undefined || c.species !== undefined || c.weightKg !== undefined, 'nothing to change: give lot, species or weightKg'),
  z.object({ cmd: z.literal('set_drop'), batchId, t: z.number().positive() }),
  z.object({ cmd: z.literal('set_mark'), batchId, event: z.enum(['TP', 'DRY_END', 'FC', 'SC']), t: z.number().positive().nullable() }),
  z.discriminatedUnion('action', [
    z.object({ cmd: z.literal('changeover'), action: z.enum(['confirm', 'reject']) }),
    z.object({ cmd: z.literal('changeover'), action: z.literal('adjust'), dropT: z.number().positive(), chargeT: z.number().positive() }),
  ]),
  z.discriminatedUnion('action', [
    z.object({
      cmd: z.literal('plan'),
      action: z.literal('add'),
      lot: z.string().trim().min(1).max(LOT_MAX),
      species: speciesField.nullable(),
      weightKg: kg,
      count: planCount.min(1),
      next: z.boolean(),
    }),
    z.object({ cmd: z.literal('plan'), action: z.literal('set'), id: batchId, left: planCount.optional(), weightKg: kg.optional() }),
    z.object({ cmd: z.literal('plan'), action: z.enum(['remove', 'next']), id: batchId }),
  ]),
  z.object({ cmd: z.literal('day'), action: z.enum(['start', 'end']) }),
  z.object({ cmd: z.literal('set_overlay'), batchId: batchId.nullable() }),
  z.object({ cmd: z.literal('list_batches'), limit: z.number().int().min(1).max(500).optional() }),
  z.object({ cmd: z.literal('get_batch'), batchId }),
  z.object({ cmd: z.literal('get_settings') }),
  z.object({ cmd: z.literal('list_machines') }),
  z.object({ cmd: z.literal('update_settings'), patch: settingsPatchSchema }),
  z.object({ cmd: z.literal('reset_settings') }).strict(),
  z.object({ cmd: z.literal('email'), batchId, to: emailTo, locale: mailLocale }),
  z.object({ cmd: z.literal('email_day'), batchIds: z.array(batchId).min(1).max(99), to: emailTo, locale: mailLocale }),
  z.object({ cmd: z.literal('test_email'), to: emailTo, locale: mailLocale }),
]);

export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    protocolVersion: z.number().int(),
    client: z.string().min(1).max(64),
    user: z.string().max(64),
    operator: z.string().min(1).max(OPERATOR_MAX).optional(),
  }),
  z.object({ type: z.literal('cmd'), id: z.string().min(1).max(64), body: commandSchema }),
]);

export function parseClientMessage(
  line: string,
): { ok: true; msg: ClientMessage } | { ok: false; id?: string; message: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return { ok: false, message: 'invalid JSON' };
  }
  const parsed = clientMessageSchema.safeParse(raw);
  if (parsed.success) return { ok: true, msg: parsed.data as ClientMessage };
  const id =
    typeof raw === 'object' && raw !== null && typeof (raw as { id?: unknown }).id === 'string'
      ? (raw as { id: string }).id
      : undefined;
  const message = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
  return id === undefined ? { ok: false, message } : { ok: false, id, message };
}
