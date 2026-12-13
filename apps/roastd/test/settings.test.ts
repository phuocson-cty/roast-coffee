import { mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import type { MachineProfile } from '@roast/drivers';
import { loadConfig, loadConfigWithWarnings } from '../src/config.js';
import { applyPatch, publicSettings, SettingsError } from '../src/settings.js';
import { tempDir } from './helpers.js';

const profile = (id: string): MachineProfile => ({ id, name: id, manufacturer: 'Test', driver: 'scripted', channels: [] });

function setup(yaml?: string) {
  const dir = tempDir('roastd-settings-');
  const file = join(dir, 'config.yaml');
  const logoDir = join(dir, 'logos');
  mkdirSync(logoDir);
  if (yaml !== undefined) writeFileSync(file, yaml);
  const ctx = { profiles: [profile('simulator'), profile('other')], logoDir };
  return { dir, file, logoDir, ctx };
}

test('applyPatch merges into raw YAML and keeps unknown and ~ paths as written', () => {
  const { file, ctx } = setup('colour: red\npaths:\n  dataDir: ~/roastdata\nbatch:\n  dryEndC: 155\n  dryendC: 1\n');
  const config = applyPatch(
    file,
    { locale: 'en', roastery: { name: 'Phước Sơn', prefix: 'PSC' }, batch: { defaultWeightKg: 12.5 } },
    ctx,
  );
  const raw = parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  expect(raw).toEqual({
    colour: 'red',
    paths: { dataDir: '~/roastdata' },
    batch: { dryEndC: 155, dryendC: 1, defaultWeightKg: 12.5 },
    locale: 'en',
    roastery: { name: 'Phước Sơn', prefix: 'PSC' },
  });
  expect(config.locale).toBe('en');
  expect(config.batch).toMatchObject({ dryEndC: 155, defaultWeightKg: 12.5 });
  expect(config.roastery).toEqual({ name: 'Phước Sơn', prefix: 'PSC' });
  expect(loadConfig(file).roastery?.prefix).toBe('PSC');
});

test('applyPatch creates a missing file and a missing directory', () => {
  const { dir, ctx } = setup();
  const file = join(dir, 'nested', 'config.yaml');
  applyPatch(file, { machine: { port: 'COM3' } }, ctx);
  expect(loadConfig(file).machine).toEqual({ profile: 'simulator', port: 'COM3' });
});

test('applyPatch writes mode 600 and publicSettings hides the password', () => {
  const { file, ctx } = setup();
  const config = applyPatch(
    file,
    {
      smtp: { host: 'smtp.example.com', port: 587, secure: false, user: 'me', from: 'me@example.com' },
      smtpPassword: 'hunter2',
    },
    ctx,
  );
  expect(config.smtp?.password).toBe('hunter2');
  expect(readFileSync(file, 'utf8')).toContain('hunter2');
  if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
  const pub = publicSettings(config);
  expect(pub.smtpPasswordSet).toBe(true);
  expect(pub.smtp).toEqual({ host: 'smtp.example.com', port: 587, secure: false, user: 'me', from: 'me@example.com' });
  expect(JSON.stringify(pub)).not.toContain('hunter2');
  expect(publicSettings(loadConfig(join(file, '..', 'none.yaml')))).toMatchObject({ smtp: null, smtpPasswordSet: false, roastery: null });
});

test('applyPatch smtp null removes the block, and an incomplete smtp block is rejected', () => {
  const { file, ctx } = setup('smtp:\n  host: h\n  port: 25\n  secure: false\n  user: u\n  from: f@x.y\n  password: p\n');
  expect(() => applyPatch(file, { smtpPassword: 'q', smtp: { host: '' } }, ctx)).toThrow(/smtp\.host/);
  const config = applyPatch(file, { smtp: null }, ctx);
  expect(config.smtp).toBeUndefined();
  expect(parse(readFileSync(file, 'utf8'))).toEqual({});
  expect(() => applyPatch(file, { smtp: { host: 'h' } }, ctx)).toThrow(/smtp\.port/);
});

test('applyPatch rejects an invalid prefix naming roastery.prefix', () => {
  const { file, ctx } = setup();
  expect(() => applyPatch(file, { roastery: { name: 'X', prefix: 'bad prefix' } }, ctx)).toThrow(/^roastery\.prefix: /);
  expect(() => applyPatch(file, { batch: { dryEndC: 5 } }, ctx)).toThrow(/batch\.dryEndC: /);
  expect(() => readFileSync(file, 'utf8')).toThrow(); // nothing was written
});

test('applyPatch rejects an unknown machine profile', () => {
  const { file, ctx } = setup();
  expect(() => applyPatch(file, { machine: { profile: 'nope' } }, ctx)).toThrow(/machine\.profile: .*nope.*simulator, other/);
  expect(applyPatch(file, { machine: { profile: 'other' } }, ctx).machine.profile).toBe('other');
});

test('applyPatch rejects a logo outside the logo dir or not an image', () => {
  const { dir, file, logoDir, ctx } = setup();
  const patch = (logo: string) => ({ roastery: { name: 'X', prefix: 'X', logo } });
  writeFileSync(join(logoDir, 'ok.png'), 'png');
  writeFileSync(join(logoDir, 'ok.JPG'), 'jpg');
  writeFileSync(join(logoDir, 'notes.txt'), 'text');
  writeFileSync(join(logoDir, 'big.png'), Buffer.alloc(1024 * 1024 + 1));
  writeFileSync(join(dir, 'outside.png'), 'png');
  mkdirSync(join(logoDir, 'sub.png'));

  expect(applyPatch(file, patch(join(logoDir, 'ok.png')), ctx).roastery?.logo).toBe(join(logoDir, 'ok.png'));
  expect(applyPatch(file, patch(join(logoDir, 'ok.JPG')), ctx).roastery?.logo).toBe(join(logoDir, 'ok.JPG'));
  expect(() => applyPatch(file, patch(join(dir, 'outside.png')), ctx)).toThrow(/roastery\.logo: .*logo folder/);
  expect(() => applyPatch(file, patch(join(logoDir, '..', 'outside.png')), ctx)).toThrow(/roastery\.logo: .*logo folder/);
  expect(() => applyPatch(file, patch(join(logoDir, 'notes.txt')), ctx)).toThrow(/roastery\.logo: .*png/);
  expect(() => applyPatch(file, patch(join(logoDir, 'big.png')), ctx)).toThrow(/roastery\.logo: .*1 MB/);
  expect(() => applyPatch(file, patch(join(logoDir, 'missing.png')), ctx)).toThrow(/roastery\.logo: /);
  expect(() => applyPatch(file, patch(join(logoDir, 'sub.png')), ctx)).toThrow(/roastery\.logo: /);
});

test('an unparsable config file is reported without echoing its content', () => {
  const { file, ctx } = setup('smtp:\n  password: hunter2\n  host: [unclosed\n');
  let error: unknown;
  try {
    applyPatch(file, { locale: 'en' }, ctx);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(SettingsError);
  const message = (error as Error).message;
  expect(message).toMatch(/not valid YAML/);
  expect(message).not.toContain('hunter2');
  expect(message).not.toContain('unclosed');
});

test.skipIf(process.platform === 'win32')('a logo link must not lead outside the logo dir or to a non-image', () => {
  const { dir, file, logoDir, ctx } = setup('smtp:\n  host: h\n  port: 25\n  secure: false\n  user: u\n  from: f@x.y\n  password: hunter2\n');
  const patch = (logo: string) => ({ roastery: { name: 'X', prefix: 'X', logo } });
  writeFileSync(join(dir, 'outside.png'), 'png');
  writeFileSync(join(logoDir, 'inside.png'), 'png');
  symlinkSync(join(dir, 'outside.png'), join(logoDir, 'escape.png'));
  symlinkSync(file, join(logoDir, 'secret.png')); // a .png name pointing at a file that is not an image
  symlinkSync(join(logoDir, 'inside.png'), join(logoDir, 'alias.png'));
  expect(() => applyPatch(file, patch(join(logoDir, 'escape.png')), ctx)).toThrow(/roastery\.logo: .*logo folder/);
  expect(() => applyPatch(file, patch(join(logoDir, 'secret.png')), ctx)).toThrow(/roastery\.logo: .*logo folder|roastery\.logo: .*png/);
  expect(applyPatch(file, patch(join(logoDir, 'alias.png')), ctx).roastery?.logo).toBe(join(logoDir, 'alias.png'));
});

test('a folder link inside the logo dir that leads outside it is rejected (junction on Windows)', () => {
  const { dir, file, logoDir, ctx } = setup();
  const outside = join(dir, 'elsewhere');
  mkdirSync(outside);
  writeFileSync(join(outside, 'x.png'), 'png');
  symlinkSync(outside, join(logoDir, 'sub'), 'junction');
  expect(() => applyPatch(file, { roastery: { name: 'X', prefix: 'X', logo: join(logoDir, 'sub', 'x.png') } }, ctx)).toThrow(
    /roastery\.logo: .*logo folder/,
  );
});

test.skipIf(process.platform === 'win32')('a link to a file in the logo dir that is not an image is rejected', () => {
  const { logoDir, file, ctx } = setup();
  writeFileSync(join(logoDir, 'config.yaml'), 'smtp:\n  password: hunter2\n'); // the logo dir can hold config.yaml
  symlinkSync(join(logoDir, 'config.yaml'), join(logoDir, 'x.png'));
  expect(() => applyPatch(file, { roastery: { name: 'X', prefix: 'X', logo: join(logoDir, 'x.png') } }, ctx)).toThrow(
    /roastery\.logo: .*\.png, \.jpg or \.jpeg/,
  );
});

test('a logo in a sibling folder that shares the logo dir name as a prefix is rejected', () => {
  const { file, logoDir, ctx } = setup();
  const evil = `${logoDir}-evil`;
  mkdirSync(evil);
  writeFileSync(join(evil, 'x.png'), 'png');
  expect(() => applyPatch(file, { roastery: { name: 'X', prefix: 'X', logo: join(evil, 'x.png') } }, ctx)).toThrow(/logo folder/);
});

test('a patch that touches smtp keeps the strict from check, even over a stored display-name from', () => {
  const { file, ctx } = setup('smtp:\n  host: h\n  port: 25\n  secure: false\n  user: u\n  from: "Shop <f@x.y>"\n  password: pw\n');
  expect(() => applyPatch(file, { smtp: { from: 'Other <o@x.y>' } }, ctx)).toThrow(/smtp\.from/);
  expect(() => applyPatch(file, { smtp: { defaultTo: 'boss@x.y' } }, ctx)).toThrow(/smtp\.from/); // still the bad stored value
  expect(applyPatch(file, { locale: 'en' }, ctx).smtp?.from).toBe('Shop <f@x.y>'); // an unrelated patch is not blocked
  expect(applyPatch(file, { smtp: { from: 'o@x.y' } }, ctx).smtp?.from).toBe('o@x.y');
});

test('smtp.password produces no config warning', () => {
  const { file, ctx } = setup();
  applyPatch(file, { smtp: { host: 'h', port: 25, secure: false, user: '', from: 'a@b.c' }, smtpPassword: 'pw' }, ctx);
  const { warnings } = loadConfigWithWarnings(file);
  expect(warnings).toEqual([]);
});

describe('a mail server change needs the password again', () => {
  const SAVED = 'smtp:\n  host: smtp.gmail.com\n  port: 465\n  secure: true\n  user: me@x.y\n  from: me@x.y\n  password: fake-pw\n';
  const REQUIRED = /smtpPassword: required when the mail server changes/;

  test.each([
    ['host', { host: 'evil.example' }],
    ['port', { port: 587 }],
    ['user', { user: 'other@x.y' }],
    ['secure true to false', { secure: false }],
  ])('a %s change without the password is rejected and the file is untouched', (_name, smtp) => {
    const { file, ctx } = setup(SAVED);
    let error: unknown;
    try {
      applyPatch(file, { smtp }, ctx);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(SettingsError);
    expect((error as Error).message).toMatch(REQUIRED);
    expect(readFileSync(file, 'utf8')).toBe(SAVED);
  });

  test('a host change with the password is accepted', () => {
    const { file, ctx } = setup(SAVED);
    const config = applyPatch(file, { smtp: { host: 'mail.example' }, smtpPassword: 'new-fake-pw' }, ctx);
    expect(config.smtp).toMatchObject({ host: 'mail.example', password: 'new-fake-pw' });
  });

  test('a password-only change, an unchanged block and a from or defaultTo change are accepted', () => {
    const { file, ctx } = setup(SAVED);
    expect(applyPatch(file, { smtpPassword: 'other-fake-pw' }, ctx).smtp?.password).toBe('other-fake-pw');
    const same = { host: 'smtp.gmail.com', port: 465, secure: true, user: 'me@x.y', from: 'me@x.y' };
    expect(applyPatch(file, { smtp: same }, ctx).smtp?.password).toBe('other-fake-pw');
    expect(applyPatch(file, { smtp: { from: 'shop@x.y', defaultTo: 'boss@x.y' } }, ctx).smtp).toMatchObject({
      from: 'shop@x.y',
      defaultTo: 'boss@x.y',
      password: 'other-fake-pw',
    });
  });

  test('secure false to true keeps the password', () => {
    const { file, ctx } = setup(SAVED.replace('secure: true', 'secure: false'));
    expect(applyPatch(file, { smtp: { secure: true } }, ctx).smtp?.secure).toBe(true);
  });

  test('a first smtp block, or one with no saved password, needs the password', () => {
    const block = { host: 'h', port: 25, secure: false, user: 'u', from: 'a@b.c' };
    const fresh = setup();
    expect(() => applyPatch(fresh.file, { smtp: block }, fresh.ctx)).toThrow(REQUIRED);
    const bare = setup('smtp:\n  host: h\n  port: 25\n  secure: false\n  user: u\n  from: a@b.c\n');
    expect(() => applyPatch(bare.file, { smtp: { from: 'd@e.f' } }, bare.ctx)).toThrow(REQUIRED);
    expect(applyPatch(fresh.file, { smtp: block, smtpPassword: 'fake-pw' }, fresh.ctx).smtp?.password).toBe('fake-pw');
  });
});

test('a roaster that is read over a port cannot be saved on the simulator port', () => {
  const { file, ctx } = setup();
  const profiles = [...ctx.profiles, { ...profile('real'), driver: 'modbus-rtu' }];
  const save = (machine: { profile?: string; port?: string }) => applyPatch(file, { machine }, { ...ctx, profiles });
  expect(() => save({ profile: 'real' })).toThrow(expect.objectContaining({ reason: 'port_required' }));
  expect(save({ profile: 'real', port: '/dev/ttyUSB0' }).machine.port).toBe('/dev/ttyUSB0');
  expect(() => save({ port: 'sim' })).toThrow(/machine\.port/);
  expect(save({ profile: 'simulator', port: 'sim' }).machine.port).toBe('sim');
});

test('other settings can still be saved when the file already has a real roaster on the simulator port', () => {
  const { file, ctx } = setup('machine:\n  profile: real\n  port: sim\n');
  const profiles = [{ ...profile('real'), driver: 'modbus-rtu' }];
  expect(applyPatch(file, { locale: 'en' }, { ...ctx, profiles }).locale).toBe('en');
});
