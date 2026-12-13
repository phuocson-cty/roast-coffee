import type { Result } from '@roast/core';
import type { MachinesResult, PublicSettings } from '@roast/protocol/browser';
import type { LockState } from '../net/appAuth';
import type { RestartNote } from './restart';

type LockStep = LockState['step'];

type Failure = Extract<Result<unknown>, { ok: false }>;

/** Everything the Settings screen holds that came from roastd behind the PIN. */
export interface SettingsData {
  settings: PublicSettings | null;
  settingsFrom: 'load' | 'write';
  machines: MachinesResult | null;
  loading: boolean;
  /** Shows the locked placeholder (with its Unlock button) instead of the form. */
  locked: boolean;
  failure: Failure | null;
  restartNote: RestartNote;
}

/**
 * The settings state after a deliberate lock or a sign out: no data of any kind stays in memory, and the screen shows the
 * locked placeholder until a fresh read succeeds (which asks for the PIN again). Not used for the automatic cases (the
 * operator change reconnect, another tab re-locking this connection), which keep what is on screen.
 */
export function clearedSettings(): SettingsData {
  return { settings: null, settingsFrom: 'load', machines: null, loading: false, locked: true, failure: null, restartNote: null };
}

export interface LoadInput {
  /** The Settings tab is showing. */
  active: boolean;
  /** It was showing at the previous run of the effect. */
  wasActive: boolean;
  connected: boolean;
  /** Settings were read before (the form exists). */
  loaded: boolean;
  /** The form has unsaved edits. */
  dirty: boolean;
  loading: boolean;
  /** The very first run of a screen made right after a deliberate lock: do not pop the PIN dialog up again. */
  skipFirst: boolean;
}

/**
 * Whether the Settings screen reads the settings now. Opening the tab reads (asking for the PIN when locked); a reconnect
 * with the tab open reads only what was never loaded; a form with edits and a read already running are left alone; and a
 * screen made right after "Lock now" waits until the tab is opened again or Unlock is pressed.
 */
export function shouldLoadSettings(i: LoadInput): boolean {
  if (i.skipFirst) return false;
  if (!i.active || !i.connected) return false;
  const opened = i.active && !i.wasActive;
  if (!opened && i.loaded) return false;
  if (i.loaded && i.dirty) return false;
  return !i.loading;
}

/**
 * Whether the settings data must be dropped because the app lock step changed. When the whole-app session ends by itself
 * (roast-web restarted, the session expired and the socket dropped, a sign out in another tab) the lock screen shows, and
 * everything read behind the Settings PIN must go with it: the next login must not show it again. Only entering `locked`
 * counts; a Settings-PIN re-lock inside a live app session never changes the step, so that form stays as it is.
 */
export function dropOnLock(prev: LockStep, next: LockStep): boolean {
  return next === 'locked' && prev !== 'locked';
}
