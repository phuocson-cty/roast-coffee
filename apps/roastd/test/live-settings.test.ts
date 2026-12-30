import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { loadConfig } from '../src/config.js';
import { LiveSettings } from '../src/liveSettings.js';
import { tempDir, TEST_PROFILE } from './helpers.js';

function make(yaml = 'roastery:\n  name: Phước Sơn\n  prefix: PS\n', { readOnly = false } = {}) {
  const dir = tempDir('roastd-live-');
  const file = join(dir, 'config.yaml');
  writeFileSync(file, yaml);
  const config = loadConfig(file);
  config.paths.dataDir = dir;
  const settings = new LiveSettings(config, { ...(!readOnly && { file }), profiles: [TEST_PROFILE] });
  return { settings, flag: join(dir, 'restart-pending') };
}

const value = <T>(r: { ok: boolean; value?: T }): T => {
  expect(r.ok).toBe(true);
  return r.value!;
};

test('language and the default weight are in force at once', () => {
  const { settings, flag } = make();
  expect(value(settings.update({ locale: 'en', batch: { defaultWeightKg: 12 } }))).toEqual({ restartRequired: false, flagError: null });
  expect(settings.current.locale).toBe('en');
  expect(settings.current.batch.defaultWeightKg).toBe(12);
  expect(settings.public()).toMatchObject({ locale: 'en', batch: { defaultWeightKg: 12 } });
  expect(existsSync(flag)).toBe(false);
});

test('a roast threshold is saved but stays as started until the restart, which is asked for once', () => {
  const { settings, flag } = make();
  expect(value(settings.update({ batch: { dryEndC: 160 } })).restartRequired).toBe(true);
  expect(settings.current.batch.dryEndC).toBe(150);
  expect(settings.public().batch.dryEndC).toBe(160);
  expect(existsSync(flag)).toBe(true);
  expect([settings.takeRestart(), settings.takeRestart()]).toEqual([true, false]);
});

test('a restart that has happened is no longer waiting', () => {
  const { settings, flag } = make();
  writeFileSync(flag, '');
  settings.clearRestart();
  expect([existsSync(flag), settings.takeRestart()]).toEqual([false, false]);
});

test('without a config file nothing can be changed', () => {
  const { settings } = make(undefined, { readOnly: true });
  expect(settings.update({ locale: 'en' })).toMatchObject({ ok: false, reason: 'settings_read_only' });
  expect(settings.reset({ roasting: false })).toMatchObject({ ok: false, reason: 'settings_read_only' });
  expect(settings.current.locale).toBe('vi');
});

test('a reset is refused while roasting, and otherwise empties the roastery at once', () => {
  const { settings } = make();
  expect(settings.reset({ roasting: true })).toMatchObject({ ok: false, reason: 'reset_while_roasting' });
  expect(settings.current.roastery?.prefix).toBe('PS');
  expect(settings.reset({ roasting: false }).ok).toBe(true);
  expect(settings.current.roastery).toBeUndefined();
  expect(settings.public().roastery).toBeNull();
});

test('the first crack temperature is in force at once and can be emptied again', () => {
  const { settings, flag } = make();
  expect(settings.current.batch.firstCrackC).toBeUndefined();
  expect(value(settings.update({ batch: { firstCrackC: 195 } })).restartRequired).toBe(false);
  expect(settings.current.batch.firstCrackC).toBe(195);
  expect(settings.update({ batch: { firstCrackC: 20 } }).ok).toBe(false);
  expect(value(settings.update({ batch: { firstCrackC: null } })).restartRequired).toBe(false);
  expect(settings.current.batch.firstCrackC).toBeUndefined();
  expect(settings.public().batch).not.toHaveProperty('firstCrackC');
  expect(existsSync(flag)).toBe(false);
});
