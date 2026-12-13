import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { loadLogo } from '../src/mail/logo.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('rest')]);

let root: string;
let logoDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'roast-logo-'));
  logoDir = join(root, 'cfg');
  mkdirSync(logoDir);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test('loadLogo returns a valid png and a valid jpeg', () => {
  writeFileSync(join(logoDir, 'a.png'), PNG);
  writeFileSync(join(logoDir, 'b.jpg'), JPG);
  expect(loadLogo(join(logoDir, 'a.png'), logoDir)).toEqual({ content: PNG, contentType: 'image/png' });
  expect(loadLogo(join(logoDir, 'b.jpg'), logoDir)).toEqual({ content: JPG, contentType: 'image/jpeg' });
});

test('loadLogo returns null when there is no path or no file', () => {
  expect(loadLogo(undefined, logoDir)).toBeNull();
  expect(loadLogo('', logoDir)).toBeNull();
  expect(loadLogo(join(logoDir, 'missing.png'), logoDir)).toBeNull();
  expect(loadLogo(logoDir, logoDir)).toBeNull();
  expect(loadLogo(join(logoDir, 'a.png'), join(root, 'no-such-dir'))).toBeNull();
});

test('loadLogo rejects a fake png', () => {
  writeFileSync(join(logoDir, 'fake.png'), 'this is text, not an image');
  expect(loadLogo(join(logoDir, 'fake.png'), logoDir)).toBeNull();
});

test('loadLogo rejects a file over 1 MB', () => {
  writeFileSync(join(logoDir, 'big.png'), Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]));
  expect(loadLogo(join(logoDir, 'big.png'), logoDir)).toBeNull();
  writeFileSync(join(logoDir, 'edge.png'), Buffer.concat([PNG, Buffer.alloc(1024 * 1024 - PNG.length)]));
  expect(loadLogo(join(logoDir, 'edge.png'), logoDir)?.content.length).toBe(1024 * 1024);
});

test('loadLogo rejects a sibling folder that only shares the name prefix', () => {
  mkdirSync(join(root, 'cfg2'));
  writeFileSync(join(root, 'cfg2', 'a.png'), PNG);
  expect(loadLogo(join(root, 'cfg2', 'a.png'), logoDir)).toBeNull();
});

test('loadLogo rejects a folder, even one inside the logo dir', () => {
  mkdirSync(join(logoDir, 'sub'));
  expect(loadLogo(join(logoDir, 'sub'), logoDir)).toBeNull();
});

test('loadLogo takes an image in a subfolder of the logo dir', () => {
  mkdirSync(join(logoDir, 'sub'));
  writeFileSync(join(logoDir, 'sub', 'a.png'), PNG);
  expect(loadLogo(join(logoDir, 'sub', 'a.png'), logoDir)?.contentType).toBe('image/png');
});

test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('loadLogo returns null for an unreadable file', () => {
  writeFileSync(join(logoDir, 'locked.png'), PNG);
  chmodSync(join(logoDir, 'locked.png'), 0o000);
  expect(loadLogo(join(logoDir, 'locked.png'), logoDir)).toBeNull();
});

test('loadLogo rejects a file outside the logo dir', () => {
  writeFileSync(join(root, 'outside.png'), PNG);
  expect(loadLogo(join(root, 'outside.png'), logoDir)).toBeNull();
  expect(loadLogo(join(logoDir, '..', 'outside.png'), logoDir)).toBeNull();
});

test.skipIf(process.platform === 'win32')('loadLogo rejects a symlink that points outside the logo dir', () => {
  writeFileSync(join(root, 'secret.png'), PNG);
  symlinkSync(join(root, 'secret.png'), join(logoDir, 'link.png'));
  expect(loadLogo(join(logoDir, 'link.png'), logoDir)).toBeNull();
});

test.skipIf(process.platform === 'win32')('loadLogo follows a symlink that stays inside the logo dir', () => {
  writeFileSync(join(logoDir, 'real.png'), PNG);
  symlinkSync(join(logoDir, 'real.png'), join(logoDir, 'link.png'));
  expect(loadLogo(join(logoDir, 'link.png'), logoDir)?.contentType).toBe('image/png');
});
