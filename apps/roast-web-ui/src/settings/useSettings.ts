import { useCallback, useEffect, useRef, useState } from 'react';
import type { Result } from '@roast/core';
import type { Locale } from '@roast/i18n';
import type { Command, MachinesResult, PublicSettings, SettingsPatch, UpdateSettingsResult } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { createLatest } from '../review/latest';
import { loadSettings } from './load';
import { noteAfterSave, noteOnLink, type RestartNote } from './restart';
import { clearedSettings } from './session';

type Failure = Extract<Result<unknown>, { ok: false }>;

export interface UseSettingsDeps {
  /** The gated send of the app: every settings command asks for the PIN first. */
  send(c: Command): Promise<Result<unknown>>;
  /** The link to roastd is down (or the bridge says so): a restart note ends when this goes true and then false again. */
  offline: boolean;
  /** Whether this connection is unlocked right now, read when a gated read fails: a refusal while locked is a cancelled PIN, not an error. */
  isUnlocked(): boolean;
  /** A roast is running (ROASTING or DEVELOPMENT): roastd restarts only after it, so link blips do not end the restart note. */
  roastRunning: boolean;
  locale: Locale;
}

export interface SettingsApi {
  /** `null` until the first read succeeded; a failed reload keeps what was loaded. */
  settings: PublicSettings | null;
  /** What produced `settings`: a read, or a save or reset (whose answer is what is stored and always replaces the form). */
  settingsFrom: 'load' | 'write';
  machines: MachinesResult | null;
  loading: boolean;
  /** The PIN was not entered, so there is no data: the screen shows the locked placeholder with an Unlock button. */
  locked: boolean;
  /** The failure of the last read or of the machine list, in the screen language. */
  error: string | null;
  /** Saved a restart-needing change that the running engine does not have yet. */
  restartNote: RestartNote;
  load(): Promise<void>;
  /** Drops everything read from roastd (a deliberate Lock now, or a sign out) and shows the locked placeholder; a read on its way is dropped too. */
  resetSession(): void;
  save(patch: SettingsPatch): Promise<Result<UpdateSettingsResult>>;
  reset(): Promise<Result<UpdateSettingsResult>>;
}

async function run(send: (c: Command) => Promise<Result<unknown>>, c: Command): Promise<Result<UpdateSettingsResult>> {
  try {
    return (await send(c)) as Result<UpdateSettingsResult>;
  } catch (err) {
    return { ok: false, code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * The settings of roastd for the Settings screen. Reads go settings first, then the machine list (one PIN dialog covers
 * both); a late answer of an older read is dropped (`createLatest`); a save or reset answer carries the settings as stored,
 * which replace the loaded ones (the screen then resets its form to them). Never throws.
 */
export function useSettings({ send, offline, isUnlocked, roastRunning, locale }: UseSettingsDeps): SettingsApi {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [settingsFrom, setSettingsFrom] = useState<'load' | 'write'>('load');
  const [machines, setMachines] = useState<MachinesResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [restartNote, setRestartNote] = useState<RestartNote>(null);
  const latest = useRef(createLatest());
  const deps = useRef({ send, isUnlocked });
  deps.current = { send, isUnlocked };

  const load = useCallback(async (): Promise<void> => {
    const token = latest.current.next();
    setLoading(true);
    setFailure(null);
    const out = await loadSettings((c) => deps.current.send(c));
    if (!latest.current.isCurrent(token)) return;
    setLoading(false);
    if (!out.ok) {
      if (deps.current.isUnlocked()) {
        setLocked(false);
        setFailure(out.result);
      } else {
        setLocked(true);
      }
      return;
    }
    setLocked(false);
    setSettingsFrom('load');
    setSettings(out.settings);
    if (out.machines !== null) setMachines(out.machines);
    setFailure(out.machinesError);
  }, []);

  const apply = useCallback(async (c: Command): Promise<Result<UpdateSettingsResult>> => {
    latest.current.next(); // a read still on its way is older than this write
    setLoading(false);
    const result = await run((cmd) => deps.current.send(cmd), c);
    if (result.ok) {
      setSettingsFrom('write');
      setSettings(result.value.settings);
      setRestartNote(noteAfterSave(result.value));
      setLocked(false);
      setFailure(null);
    }
    return result;
  }, []);

  const resetSession = useCallback((): void => {
    latest.current.next(); // a read or write answer still on its way must not bring the data back
    const c = clearedSettings();
    setSettings(c.settings);
    setSettingsFrom(c.settingsFrom);
    setMachines(c.machines);
    setLoading(c.loading);
    setLocked(c.locked);
    setFailure(c.failure);
    setRestartNote(c.restartNote);
  }, []);

  const save = useCallback((patch: SettingsPatch) => apply({ cmd: 'update_settings', patch }), [apply]);
  const reset = useCallback(() => apply({ cmd: 'reset_settings' }), [apply]);

  // The link went down and came back since a restart-needing save: roastd has restarted.
  useEffect(() => {
    setRestartNote((note) => noteOnLink(note, offline, roastRunning));
  }, [offline, roastRunning]);

  // Leaving for good: an answer still on its way must not set state.
  useEffect(() => {
    const l = latest.current;
    return () => void l.next();
  }, []);

  return {
    settings,
    settingsFrom,
    machines,
    loading,
    locked,
    error: failure === null ? null : errorText(locale, failure),
    restartNote,
    load,
    resetSession,
    save,
    reset,
  };
}
