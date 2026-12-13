import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import type { Result } from '@roast/core';
import type { BatchListItem, EmailStatus, UpdateSettingsResult } from '@roast/protocol';
import { loadConfig } from '../src/config.js';
import { Roastd } from '../src/daemon.js';
import type { MailMessage } from '../src/mail/compose.js';
import { resetSetup } from '../src/settings.js';
import { Store } from '../src/store.js';
import { FakeClock, ScriptedDriver, TEST_PROFILE, tempDir } from './helpers.js';

// 2026-12-07 08:00 local time
const T0 = new Date(2026, 11, 7, 8, 0, 0).getTime();

const SETUP_YAML = [
  'locale: en',
  'roastery:',
  '  name: Phước Sơn',
  '  prefix: PSC',
  'machine:',
  '  profile: other',
  '  port: COM3',
  'batch:',
  '  defaultWeightKg: 12',
  '  dryEndC: 160',
  'smtp:',
  '  host: smtp.example.com',
  '  port: 587',
  '  secure: false',
  '  user: me@example.com',
  '  from: me@example.com',
  '  password: hunter2-secret',
  'custom: 1',
  '',
].join('\n');

const running: Roastd[] = [];
const stores: Store[] = [];
afterEach(async () => {
  while (running.length) await running.pop()!.stop();
  while (stores.length) stores.pop()!.close();
});

const okValue = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
};

/**
 * A daemon whose config.yaml and running config both hold a full setup: a real machine profile unless `simulator`, which
 * also drops the non-default dryEndC unless `threshold` keeps it. `send` replaces the SMTP transport.
 */
function make(opts: { simulator?: boolean; threshold?: boolean; send?: (m: MailMessage) => Promise<void> } = {}) {
  const dir = tempDir('roastd-reset-');
  const configFile = join(dir, 'config.yaml');
  let yaml = SETUP_YAML;
  if (opts.simulator) yaml = yaml.replace('profile: other', 'profile: simulator').replace('port: COM3', 'port: sim');
  if (opts.simulator && !opts.threshold) yaml = yaml.replace('  dryEndC: 160\n', '');
  writeFileSync(configFile, yaml);
  const clock = new FakeClock(T0);
  const config = loadConfig(configFile);
  config.paths.dataDir = dir;
  config.paths.logsDir = join(dir, 'roast-logs'); // never the real ~/roast-logs
  config.paths.backupsDir = join(dir, 'roast-backups'); // nor ~/roast-backups
  const store = Store.open(join(dir, 'roast.db'));
  stores.push(store);
  const exits: number[] = [];
  const daemon = new Roastd({
    config, store, driver: new ScriptedDriver(clock), profile: TEST_PROFILE, clock,
    clockSynced: async () => true, requestExit: () => exits.push(clock.now()), log: () => {}, ...(opts.send ? { send: opts.send } : {}),
    configFile, profiles: [TEST_PROFILE, { ...TEST_PROFILE, id: 'other' }],
  });
  running.push(daemon);
  const snaps: Array<{ snapshot: { setupComplete: boolean } }> = [];
  daemon.on('snapshot', (m) => snaps.push(m));
  const pushes: EmailStatus[] = [];
  daemon.on('email_status', (m) => pushes.push(m));
  return { dir, clock, config, configFile, store, daemon, exits, snaps, pushes };
}

const restartFlag = (dir: string) => join(dir, 'restart-pending');
const modeOf = (file: string) => statSync(file).mode & 0o777;

test('resetSetup removes the five setup keys and keeps every other key', () => {
  const dir = tempDir('roastd-reset-file-');
  const file = join(dir, 'config.yaml');
  writeFileSync(file, `${SETUP_YAML}paths:\n  dataDir: ~/roastdata\n`);
  resetSetup(file);
  expect(parse(readFileSync(file, 'utf8'))).toEqual({ custom: 1, paths: { dataDir: '~/roastdata' } });
  expect(readFileSync(file, 'utf8')).not.toContain('hunter2');
});

test('resetSetup writes mode 600 and a second run leaves identical content', () => {
  const dir = tempDir('roastd-reset-file-');
  const file = join(dir, 'config.yaml');
  writeFileSync(file, SETUP_YAML, { mode: 0o644 });
  resetSetup(file);
  if (process.platform !== 'win32') expect(modeOf(file)).toBe(0o600);
  const first = readFileSync(file, 'utf8');
  resetSetup(file);
  expect(readFileSync(file, 'utf8')).toBe(first);
  if (process.platform !== 'win32') expect(modeOf(file)).toBe(0o600);
});

test('resetSetup leaves a missing file missing and refuses a file that is not a YAML mapping', () => {
  const dir = tempDir('roastd-reset-file-');
  const missing = join(dir, 'none.yaml');
  resetSetup(missing);
  expect(existsSync(missing)).toBe(false);
  const bad = join(dir, 'bad.yaml');
  writeFileSync(bad, '- a\n- b\n');
  expect(() => resetSetup(bad)).toThrow(/not a YAML mapping/);
  // the message reaches the browser: the file name only, never the directory
  expect(() => resetSetup(bad)).toThrow(/^bad\.yaml is not a YAML mapping$/);
  expect(readFileSync(bad, 'utf8')).toBe('- a\n- b\n');
});

test('reset_settings from a configured IDLE daemon returns the defaults and restartRequired for a real machine', async () => {
  const { daemon, dir, configFile, snaps, exits, clock } = make();
  await daemon.start();
  expect(daemon.snapshot()).toMatchObject({ setupComplete: true, locale: 'en' });
  const r = okValue(await daemon.handle({ cmd: 'reset_settings' }, 'Lan')) as UpdateSettingsResult;
  expect(r.restartRequired).toBe(true);
  expect(r.settings).toMatchObject({
    locale: 'vi',
    roastery: null,
    smtp: null,
    smtpPasswordSet: false,
    machine: { profile: 'simulator', port: 'sim' },
    batch: { defaultWeightKg: 15, dryEndC: 150, rorWindowSec: 30, tpRiseC: 1, tpConsecutive: 5 },
  });
  expect(parse(readFileSync(configFile, 'utf8'))).toEqual({ custom: 1 });
  expect(existsSync(restartFlag(dir))).toBe(true);
  expect(snaps.at(-1)!.snapshot.setupComplete).toBe(false);
  expect(daemon.snapshot()).toMatchObject({ setupComplete: false, locale: 'vi', defaults: { weightKg: 15 }, email: { ready: false } });
  expect(okValue(await daemon.handle({ cmd: 'get_settings' }, 'Lan'))).toMatchObject({ roastery: null, locale: 'vi', smtpPasswordSet: false });
  expect(exits).toHaveLength(0); // the reply goes out first
  await clock.advance(1000);
  expect(exits).toHaveLength(1);
});

test('reset_settings with the simulator already set needs no restart', async () => {
  const { daemon, dir } = make({ simulator: true });
  await daemon.start();
  const r = okValue(await daemon.handle({ cmd: 'reset_settings' }, 'Lan')) as UpdateSettingsResult;
  expect(r.restartRequired).toBe(false);
  expect(r.settings).toMatchObject({ roastery: null, smtp: null, machine: { profile: 'simulator', port: 'sim' } });
  expect(existsSync(restartFlag(dir))).toBe(false);
  expect(daemon.snapshot().setupComplete).toBe(false);
});

test('reset_settings is refused while a roast is running and leaves the file untouched', async () => {
  for (const phase of ['ROASTING', 'DEVELOPMENT'] as const) {
    const { daemon, configFile, snaps, dir, clock } = make();
    await daemon.start();
    okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan'));
    await clock.advance(3000);
    if (phase === 'DEVELOPMENT') okValue(await daemon.handle({ cmd: 'mark', event: 'FC' }, 'Lan'));
    expect(daemon.snapshot().state).toBe(phase);
    const before = readFileSync(configFile);
    const count = snaps.length;
    expect(await daemon.handle({ cmd: 'reset_settings' }, 'Lan')).toEqual({
      ok: false,
      code: 'INVALID_STATE',
      message: 'cannot reset setup while a roast is running', reason: 'reset_while_roasting',
    });
    expect(readFileSync(configFile).equals(before)).toBe(true);
    expect(snaps).toHaveLength(count);
    expect(existsSync(restartFlag(dir))).toBe(false);
    expect(daemon.snapshot().setupComplete).toBe(true);
  }
});

test('reset_settings works in SUMMARY and the stored batches still list', async () => {
  const { daemon, clock, snaps } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(3000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  expect(daemon.snapshot().state).toBe('SUMMARY');
  okValue(await daemon.handle({ cmd: 'reset_settings' }, 'Lan'));
  expect(daemon.snapshot()).toMatchObject({ state: 'SUMMARY', setupComplete: false });
  expect(snaps.at(-1)!.snapshot.setupComplete).toBe(false);
  const list = okValue(await daemon.handle({ cmd: 'list_batches' }, 'Lan')) as BatchListItem[];
  expect(list.map((b) => b.id)).toEqual([batchId]);
});

test('reset_settings is read-only without a config file', async () => {
  const dir = tempDir('roastd-reset-ro-');
  const clock = new FakeClock(T0);
  const config = loadConfig(join(dir, 'none.yaml'));
  config.paths.dataDir = dir;
  config.paths.logsDir = join(dir, 'roast-logs');
  config.paths.backupsDir = join(dir, 'roast-backups');
  const store = Store.open(join(dir, 'roast.db'));
  stores.push(store);
  const daemon = new Roastd({
    config, store, driver: new ScriptedDriver(clock), profile: TEST_PROFILE, clock,
    clockSynced: async () => true, requestExit: () => {}, log: () => {},
  });
  running.push(daemon);
  await daemon.start();
  expect(await daemon.handle({ cmd: 'reset_settings' }, 'Lan')).toEqual({ ok: false, code: 'INTERNAL', message: 'settings are read-only', reason: 'settings_read_only' });
});

test('reset_settings twice from IDLE: the second reply equals the first and nothing changes', async () => {
  const { daemon, dir, configFile } = make({ simulator: true });
  await daemon.start();
  const first = await daemon.handle({ cmd: 'reset_settings' }, 'Lan');
  expect(okValue(first)).toMatchObject({ restartRequired: false });
  const after = readFileSync(configFile);
  expect(await daemon.handle({ cmd: 'reset_settings' }, 'Lan')).toEqual(first);
  expect(readFileSync(configFile).equals(after)).toBe(true);
  expect(existsSync(restartFlag(dir))).toBe(false);
});

test('a non-default threshold left in the file makes reset_settings restartRequired on the simulator', async () => {
  const { daemon, dir, config } = make({ simulator: true, threshold: true });
  await daemon.start();
  expect(config.batch.dryEndC).toBe(160);
  const r = okValue(await daemon.handle({ cmd: 'reset_settings' }, 'Lan')) as UpdateSettingsResult;
  expect(r.restartRequired).toBe(true);
  expect(r.settings).toMatchObject({ machine: { profile: 'simulator', port: 'sim' }, batch: { dryEndC: 150 } });
  expect(existsSync(restartFlag(dir))).toBe(true);
});

test('a mail queued before reset_settings fails visibly once the smtp block is gone', async () => {
  const { daemon, clock, config, pushes, store } = make({ simulator: true, send: async () => { throw new Error('connect failed'); } });
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(3000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  const waitFor = <T>(fn: () => T | Promise<T>) => vi.waitFor(fn, { timeout: 10_000 }); // real time: exports run in the background
  await waitFor(() => expect(existsSync(join(config.paths.logsDir, `${batchId}.png`))).toBe(true));
  okValue(await daemon.handle({ cmd: 'email', batchId, to: 'customer@example.com' }, 'Lan'));
  await waitFor(() => expect(pushes.some((p) => p.status === 'retrying')).toBe(true)); // queued again, waiting 30 s
  expect(store.countQueuedEmails()).toBe(1);
  okValue(await daemon.handle({ cmd: 'reset_settings' }, 'Lan'));
  expect(daemon.snapshot().email.ready).toBe(false);
  await clock.advance(60_000);
  await waitFor(() => expect(pushes.some((p) => p.status === 'failed')).toBe(true));
  expect(pushes.find((p) => p.status === 'failed')).toMatchObject({ batchId, to: 'customer@example.com', error: 'email is not set up' });
  expect(store.countQueuedEmails()).toBe(0);
});
