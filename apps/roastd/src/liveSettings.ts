import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ErrorCode, FailureReason, Result } from '@roast/core';
import type { MachineProfile } from '@roast/drivers';
import type { PublicSettings, SettingsPatch } from '@roast/protocol';
import { configSchema, finishConfig, type Config } from './config.js';
import { applyPatch, publicSettings, resetSetup, SettingsError } from './settings.js';

/** Written when a saved setting needs a restart; the deploy hook writes the same file. */
const RESTART_FLAG = 'restart-pending';

/** The batch thresholds the engine is built with. */
const STARTED_WITH = ['dryEndC', 'rorWindowSec', 'tpRiseC', 'tpConsecutive'] as const;

export interface SettingsChange {
  restartRequired: boolean;
  /** The settings are saved, but the restart could not be scheduled. */
  flagError: Error | null;
}

const fail = (code: ErrorCode, message: string, reason?: FailureReason): Result<never> => ({ ok: false, code, message, ...(reason && { reason }) });

/**
 * The one owner of the settings while roastd runs: what is in force, what config.yaml says, and which of the two a
 * change reaches at once. Language, roastery, default weight, first crack temperature and mail apply at once. The roaster and the
 * engine's thresholds apply after a restart, which this module asks for through a flag file.
 */
export class LiveSettings {
  /** What config.yaml says, once a change made it differ from what is running. */
  private saved: Config | null = null;

  /** `running` becomes this module's: it is updated in place as changes apply. */
  constructor(
    private readonly running: Config,
    private readonly opts: { file?: string; profiles: MachineProfile[] },
  ) {}

  /** What the running daemon uses now. */
  get current(): Config {
    return this.running;
  }

  /** The settings as the file says them, without the mail password. */
  public(): PublicSettings {
    return publicSettings(this.saved ?? this.running);
  }

  update(patch: SettingsPatch): Result<SettingsChange> {
    const { file, profiles } = this.opts;
    if (!file) return fail('INTERNAL', 'settings are read-only', 'settings_read_only');
    let next: Config;
    try {
      next = applyPatch(file, patch, { profiles, logoDir: dirname(file) });
    } catch (err) {
      if (err instanceof SettingsError) return fail('BAD_REQUEST', err.message, err.reason);
      throw err;
    }
    if (next.roastery) this.running.roastery = next.roastery;
    return this.apply(next);
  }

  /**
   * Clears the setup information in config.yaml (see resetSetup), so the built-in defaults apply until it is configured
   * again. Only between roasts: the roaster goes back to the simulator at the next restart.
   */
  reset({ roasting }: { roasting: boolean }): Result<SettingsChange> {
    const { file } = this.opts;
    if (!file) return fail('INTERNAL', 'settings are read-only', 'settings_read_only');
    if (roasting) return fail('INVALID_STATE', 'cannot reset setup while a roast is running', 'reset_while_roasting');
    try {
      resetSetup(file);
    } catch (err) {
      if (err instanceof SettingsError) return fail('BAD_REQUEST', err.message, err.reason);
      throw err;
    }
    // Everything resetSetup removes falls back to its schema default.
    delete this.running.roastery;
    return this.apply(finishConfig(configSchema.parse({})));
  }

  /** True once when a restart is waiting; the flag is removed. */
  takeRestart(): boolean {
    if (!existsSync(this.flagPath)) return false;
    unlinkSync(this.flagPath);
    return true;
  }

  /** The daemon has just started: a restart that was waiting has happened. */
  clearRestart(): void {
    this.takeRestart();
  }

  private get flagPath(): string {
    return join(this.running.paths.dataDir, RESTART_FLAG);
  }

  private apply(next: Config): Result<SettingsChange> {
    const running = this.running;
    const restartRequired =
      next.machine.profile !== running.machine.profile ||
      next.machine.port !== running.machine.port ||
      STARTED_WITH.some((k) => next.batch[k] !== running.batch[k]);
    this.saved = { ...next, paths: running.paths };
    running.locale = next.locale;
    running.batch.defaultWeightKg = next.batch.defaultWeightKg;
    if (next.batch.firstCrackC === undefined) delete running.batch.firstCrackC;
    else running.batch.firstCrackC = next.batch.firstCrackC;
    if (next.smtp) running.smtp = next.smtp;
    else delete running.smtp;
    let flagError: Error | null = null;
    if (restartRequired) {
      try {
        writeFileSync(this.flagPath, '');
      } catch (err) {
        flagError = err as Error;
      }
    }
    return { ok: true, value: { restartRequired, flagError } };
  }
}
