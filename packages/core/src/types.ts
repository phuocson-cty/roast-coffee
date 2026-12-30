export type MarkType = 'TP' | 'DRY_END' | 'FC' | 'SC';
export type EventType = 'CHARGE' | MarkType | 'DROP' | 'GAS_AIR' | 'NOTE' | 'ABORT';
export type SessionState = 'IDLE' | 'ROASTING' | 'DEVELOPMENT' | 'SUMMARY';
export type Phase = 'IDLE' | 'DRYING' | 'MAILLARD' | 'DEVELOPMENT';
export type BatchStatus = 'roasting' | 'dropped' | 'aborted';
/** The kind of coffee in a batch. The detail (origin, grade, supplier) is free text, kept in `BatchMeta.lot`. */
export type Species = 'robusta' | 'arabica' | 'liberica';
export const SPECIES: readonly Species[] = ['robusta', 'arabica', 'liberica'];

/** One raw reading from a roaster driver. Temperatures in °C. */
export interface Reading {
  bt: number | null;
  et: number | null;
  extra?: Record<string, number | null>;
}

/** One stored sample of a batch. `t` is seconds since CHARGE (negative before it). RoR in °C/min. */
export interface Sample {
  t: number;
  bt: number | null;
  et: number | null;
  ror: number | null;
  extra?: Record<string, number | null>;
}

export interface EventPayload {
  gas?: number;
  air?: number;
  text?: string;
}

export interface RoastEvent {
  type: EventType;
  t: number;
  bt: number | null;
  et: number | null;
  /** 'auto' or the operator name. */
  source: string;
  payload?: EventPayload;
}

export interface BatchMeta {
  id: string;
  /** The detail of the material (the screen calls it "Nguyên liệu"): what the operator typed, or `Batch-N`. */
  lot: string;
  /** Absent or null: not said (every batch before species existed). */
  species?: Species | null;
  weightKg: number;
  roastedKg: number | null;
  operator: string;
  profileId: string;
  /** Epoch ms of CHARGE. */
  chargeAt: number;
  endedAt: number | null;
  status: BatchStatus;
}

export interface EngineOptions {
  rorWindowSec: number;
  tpRiseC: number;
  tpConsecutive: number;
  dryEndC: number;
}

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  rorWindowSec: 30,
  tpRiseC: 1.0,
  tpConsecutive: 5,
  dryEndC: 150,
};

export type ErrorCode =
  | 'INVALID_STATE'
  | 'ALREADY_MARKED'
  | 'NOT_FOUND'
  | 'BAD_REQUEST'
  | 'UNKNOWN_COMMAND'
  | 'INTERNAL';

/**
 * Why a command was refused, where a screen has its own words for it. roastd's `message` stays for the log and for the
 * refusals that have no reason.
 */
export type FailureReason =
  | 'email_not_set_up'
  | 'email_rate_limit'
  | 'smtp_password_required'
  | 'unknown_profile'
  | 'port_required'
  | 'bad_prefix'
  | 'reset_while_roasting'
  | 'settings_read_only'
  | 'mark_out_of_range'
  | 'just_changed_over'
  | 'changeover_out_of_range'
  | 'changeover_gone'
  | 'plan_item_gone'
  | 'day_still_roasting';

export type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; message: string; reason?: FailureReason };
