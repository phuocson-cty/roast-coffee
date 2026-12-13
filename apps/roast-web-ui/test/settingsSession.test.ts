import { describe, expect, test } from 'vitest';
import { clearedSettings, dropOnLock, shouldLoadSettings, type LoadInput } from '../src/settings/session';
import { formFromSettings } from '../src/settings/form';
import { shouldAdopt } from '../src/settings/saveState';
import { configured } from './settingsFixtures';

describe('clearedSettings', () => {
  test('holds no settings, no machines, no error, no note and shows the locked placeholder', () => {
    const c = clearedSettings();
    expect(c.settings).toBeNull();
    expect(c.machines).toBeNull();
    expect(c.failure).toBeNull();
    expect(c.restartNote).toBeNull();
    expect(c.loading).toBe(false);
    expect(c.locked).toBe(true);
    expect(c.settingsFrom).toBe('load');
  });

  test('every call gives a fresh object', () => {
    expect(clearedSettings()).not.toBe(clearedSettings());
  });

  test('a screen made after the reset has nothing to adopt until a load brings settings', () => {
    const c = clearedSettings();
    // The screen adopts only when there are settings; a fresh screen (no base, no form) adopts the first load at once.
    expect(c.settings).toBeNull();
    expect(shouldAdopt('load', null, null)).toBe(true);
    const loaded = configured();
    expect(formFromSettings(loaded).name).toBe('Phước Sơn Coffee');
  });
});

describe('shouldLoadSettings', () => {
  const base: LoadInput = { active: true, wasActive: false, connected: true, loaded: false, dirty: false, loading: false, skipFirst: false };

  test('opening the tab reads the settings', () => {
    expect(shouldLoadSettings(base)).toBe(true);
  });
  test('not while the tab is hidden or the link is down', () => {
    expect(shouldLoadSettings({ ...base, active: false })).toBe(false);
    expect(shouldLoadSettings({ ...base, connected: false })).toBe(false);
  });
  test('a reconnect with the tab open reads only what was never loaded', () => {
    expect(shouldLoadSettings({ ...base, wasActive: true, loaded: true })).toBe(false);
    expect(shouldLoadSettings({ ...base, wasActive: true, loaded: false })).toBe(true);
  });
  test('an edited form is left alone, and so is a read already running', () => {
    expect(shouldLoadSettings({ ...base, loaded: true, dirty: true })).toBe(false);
    expect(shouldLoadSettings({ ...base, loading: true })).toBe(false);
  });
  test('the first run after a deliberate lock does not ask for the PIN again', () => {
    expect(shouldLoadSettings({ ...base, wasActive: true, skipFirst: true })).toBe(false);
  });
});

describe('dropOnLock', () => {
  test('entering the locked step from a running app drops the settings data', () => {
    expect(dropOnLock('open', 'locked')).toBe(true);
    expect(dropOnLock('rechecking', 'locked')).toBe(true);
    expect(dropOnLock('submitting', 'locked')).toBe(true);
    expect(dropOnLock('checking', 'locked')).toBe(true);
  });
  test('staying locked, or any other step, drops nothing', () => {
    expect(dropOnLock('locked', 'locked')).toBe(false);
    expect(dropOnLock('open', 'open')).toBe(false);
    expect(dropOnLock('open', 'rechecking')).toBe(false);
    expect(dropOnLock('locked', 'submitting')).toBe(false);
    expect(dropOnLock('submitting', 'open')).toBe(false);
    expect(dropOnLock('checking', 'open')).toBe(false);
  });
});
