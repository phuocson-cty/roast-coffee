import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { PinStore } from '../src/pin.js';

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'roast-web-pin-'));
  file = join(dir, 'state', 'pin.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('isSet is false until a PIN is stored', () => {
  const pins = new PinStore(file);
  expect(pins.isSet()).toBe(false);
  expect(pins.set('1234')).toEqual({ ok: true });
  expect(pins.isSet()).toBe(true);
  expect(new PinStore(file).isSet()).toBe(true);
});

test('the PIN file is private on a POSIX system', () => {
  if (process.platform === 'win32') return;
  new PinStore(file).set('1234');
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(statSync(join(dir, 'state')).mode & 0o777).toBe(0o700);
});

test('verify accepts the PIN and refuses another', () => {
  const pins = new PinStore(file);
  pins.set('1234');
  expect(pins.verify('1234')).toEqual({ ok: true });
  expect(pins.verify('9999')).toEqual({ ok: false, reason: 'wrong_pin' });
});

test('a PIN is 4 to 8 digits', () => {
  const pins = new PinStore(file);
  for (const bad of ['12', 'abcd', '123', '123456789', '12 34', '', '１２３４']) {
    expect(pins.set(bad), bad).toEqual({ ok: false, reason: 'invalid_pin' });
  }
  expect(pins.isSet()).toBe(false);
  expect(pins.set('1234')).toEqual({ ok: true });
  expect(new PinStore(join(dir, 'other.json')).set('12345678')).toEqual({ ok: true });
});

test('changing a PIN needs the current one', () => {
  const pins = new PinStore(file);
  pins.set('1234');
  expect(pins.set('5678')).toEqual({ ok: false, reason: 'already_set' });
  expect(pins.set('5678', '0000')).toEqual({ ok: false, reason: 'wrong_pin' });
  expect(pins.verify('1234')).toEqual({ ok: true });
  expect(pins.set('5678', '1234')).toEqual({ ok: true });
  expect(pins.verify('1234')).toEqual({ ok: false, reason: 'wrong_pin' });
  expect(pins.verify('5678')).toEqual({ ok: true });
});

test('five wrong PINs lock verification for 30 seconds, then it recovers', () => {
  let now = 1_000_000;
  const pins = new PinStore(file, () => now);
  pins.set('1234');
  for (let i = 0; i < 5; i++) expect(pins.verify('0000')).toEqual({ ok: false, reason: 'wrong_pin' });
  expect(pins.verify('1234')).toEqual({ ok: false, reason: 'locked_out' });
  now += 29_000;
  expect(pins.verify('1234')).toEqual({ ok: false, reason: 'locked_out' });
  now += 2_000;
  expect(pins.verify('1234')).toEqual({ ok: true });
});

test('a success resets the count of failures', () => {
  const pins = new PinStore(file, () => 1);
  pins.set('1234');
  for (let i = 0; i < 4; i++) pins.verify('0000');
  expect(pins.verify('1234')).toEqual({ ok: true });
  for (let i = 0; i < 4; i++) expect(pins.verify('0000')).toEqual({ ok: false, reason: 'wrong_pin' });
  expect(pins.verify('1234')).toEqual({ ok: true });
});

test('a wrong current PIN counts toward the lock-out', () => {
  const pins = new PinStore(file, () => 1);
  pins.set('1234');
  for (let i = 0; i < 5; i++) pins.set('5678', '0000');
  expect(pins.set('5678', '1234')).toEqual({ ok: false, reason: 'locked_out' });
});

test('a corrupt or foreign file reads as not set', () => {
  const pins = new PinStore(file);
  pins.set('1234');
  writeFileSync(file, '{not json');
  expect(pins.isSet()).toBe(false);
  expect(pins.verify('1234')).toEqual({ ok: false, reason: 'wrong_pin' });
  writeFileSync(file, JSON.stringify({ v: 2, salt: 'aa', hash: 'bb' }));
  expect(pins.isSet()).toBe(false);
  // a new PIN can then be set without a current one
  expect(pins.set('4321')).toEqual({ ok: true });
  expect(pins.verify('4321')).toEqual({ ok: true });
});

test('the stored file holds a salted hash, never the PIN', () => {
  const pin = '73915846';
  new PinStore(file).set(pin);
  const text = readFileSync(file, 'utf8');
  const json = JSON.parse(text);
  expect(json.v).toBe(1);
  expect(typeof json.salt).toBe('string');
  expect(typeof json.hash).toBe('string');
  expect(text).not.toContain(pin);
  const other = join(dir, 'b.json');
  new PinStore(other).set(pin);
  expect(JSON.parse(readFileSync(other, 'utf8')).hash).not.toBe(json.hash);
});

test('generation starts at 0 and rises by one on every successful set only', () => {
  const pins = new PinStore(file);
  expect(pins.generation).toBe(0);
  expect(pins.set('12')).toEqual({ ok: false, reason: 'invalid_pin' });
  expect(pins.generation).toBe(0);
  expect(pins.set('1234')).toEqual({ ok: true });
  expect(pins.generation).toBe(1);
  expect(pins.set('5678').ok).toBe(false); // already set, no current
  expect(pins.set('5678', '0000').ok).toBe(false); // wrong current
  expect(pins.generation).toBe(1);
  expect(pins.set('5678', '1234')).toEqual({ ok: true });
  expect(pins.generation).toBe(2);
});
