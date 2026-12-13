import { mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { batchPrefix, loadConfig, loadConfigWithWarnings } from '../src/config.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'roastd-config-'));

test('missing file gives defaults and no roastery', () => {
  const c = loadConfig(join(tmp(), 'nope.yaml'));
  expect(c.locale).toBe('vi');
  expect(c.machine).toEqual({ profile: 'simulator', port: 'sim' });
  expect(c.batch).toEqual({ defaultWeightKg: 15, dryEndC: 150, rorWindowSec: 30, tpRiseC: 1.0, tpConsecutive: 5 });
  expect(c.roastery).toBeUndefined();
  expect(c.paths.dataDir).toBe(join(homedir(), '.local', 'share', 'roastd'));
  expect(c.paths.logsDir).toBe(join(homedir(), 'roast-logs'));
  expect(c.paths.backupsDir).toBe(join(homedir(), 'roast-backups'));
  expect(batchPrefix(c)).toBe('PS');
});

test('partial file merges with defaults', () => {
  const f = join(tmp(), 'config.yaml');
  writeFileSync(f, 'batch:\n  dryEndC: 155\nroastery:\n  name: Phước Sơn\n  prefix: PSC\n');
  const c = loadConfig(f);
  expect(c.batch.dryEndC).toBe(155);
  expect(c.batch.rorWindowSec).toBe(30);
  expect(c.roastery).toEqual({ name: 'Phước Sơn', prefix: 'PSC' });
  expect(batchPrefix(c)).toBe('PSC');
});

test('invalid value throws naming the field', () => {
  const f = join(tmp(), 'config.yaml');
  writeFileSync(f, 'batch:\n  dryEndC: hot\n');
  expect(() => loadConfig(f)).toThrow(/batch\.dryEndC/);
});

test('a smtp.from that is not a bare address still loads, with a warning', () => {
  const smtp = (from: string) => `smtp:\n  host: smtp.gmail.com\n  port: 465\n  secure: true\n  user: a@b.co\n  from: "${from}"\n`;
  const f = join(tmp(), 'config.yaml');
  const warning = 'smtp.from is not a bare email address; email is off until it is fixed in the web Settings tab';
  for (const bad of ['Phuoc Son <a@b.co>', 'not an address']) {
    writeFileSync(f, smtp(bad));
    const { config, warnings } = loadConfigWithWarnings(f);
    expect(config.smtp?.from).toBe(bad);
    expect(warnings).toEqual([warning]);
  }
  writeFileSync(f, smtp('a@b.co'));
  const ok = loadConfigWithWarnings(f);
  expect(ok.config.smtp?.from).toBe('a@b.co');
  expect(ok.warnings).toEqual([]);
});

test('paths expand a leading ~', () => {
  const f = join(tmp(), 'config.yaml');
  writeFileSync(f, 'paths:\n  dataDir: ~/roastdata\n');
  expect(loadConfig(f).paths.dataDir).toBe(join(homedir(), 'roastdata'));
});

test('unknown keys are reported as warnings', () => {
  const f = join(tmp(), 'config.yaml');
  writeFileSync(f, 'colour: red\nbatch:\n  dryendC: 155\n  tpRiseC: 2\nmachine:\n  profile: simulator\n  prt: x\n');
  const { config, warnings } = loadConfigWithWarnings(f);
  expect(warnings.sort()).toEqual(['unknown key batch.dryendC', 'unknown key colour', 'unknown key machine.prt']);
  expect(config.batch.dryEndC).toBe(150);
  expect(config.batch.tpRiseC).toBe(2);
  expect(loadConfigWithWarnings(join(tmp(), 'nope.yaml')).warnings).toEqual([]);
});

test('a YAML parse error names the line but never quotes the file', () => {
  const f = join(tmp(), 'config.yaml');
  writeFileSync(f, 'smtp:\n  password: s3cr3tPW: x\n');
  let error: unknown;
  try {
    loadConfig(f);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(Error);
  const { message, stack } = error as Error;
  expect(message).toMatch(/not valid YAML/);
  expect(message).toMatch(/line 2/);
  expect(message).not.toContain('s3cr3tPW');
  expect(stack ?? '').not.toContain('s3cr3tPW');
});

test('an unknown language warns and falls back to the default', () => {
  const f = join(tmp(), 'config.yaml');
  writeFileSync(f, 'locale: xx\n');
  const r = loadConfigWithWarnings(f);
  expect(r.config.locale).toBe('vi');
  expect(r.warnings).toContain('unknown language xx: using vi');
});
