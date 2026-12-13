import { expect, test } from 'vitest';
import { en, vi, t, type MessageKey } from '@roast/i18n';

test('every key exists in both locales and is non-empty', () => {
  const enKeys = Object.keys(en).sort();
  expect(Object.keys(vi).sort()).toEqual(enKeys);
  expect(enKeys.length).toBeGreaterThan(0);
  for (const key of enKeys) {
    expect(en[key as MessageKey].trim(), `en ${key}`).not.toBe('');
    expect(vi[key as MessageKey].trim(), `vi ${key}`).not.toBe('');
  }
});

test('t substitutes params and leaves unknown placeholders', () => {
  expect(t('en', 'event.FC', { time: '12:00:01', bt: '08:30' })).toBe('[12:00:01] First Crack marked at 08:30');
  expect(t('vi', 'event.FC', { time: '12:00:01', bt: '08:30' })).toBe('[12:00:01] First Crack lúc 08:30');
  expect(t('en', 'warn.longBatch', { n: 31 })).toBe('Batch running 31 min: forgot Drop?');
  expect(t('vi', 'warn.longBatch', {})).toBe('Mẻ đã chạy {n} phút: quên Xả?');
  expect(t('en', 'event.GAS_AIR', { time: '12:00:01', text: 0 })).toBe('[12:00:01] Gas/Air: 0');
});

test('the app lock screen has its seven keys in both locales', () => {
  for (const name of ['title', 'prompt', 'ok', 'wrong', 'lockedOut', 'failed', 'signOut']) {
    expect(Object.keys(en), `en web.lock.${name}`).toContain(`web.lock.${name}`);
    expect(Object.keys(vi), `vi web.lock.${name}`).toContain(`web.lock.${name}`);
  }
});

test('the This device section has its keys in both locales', () => {
  const keys = [
    'web.dev.title', 'web.dev.operator', 'web.dev.change', 'web.dev.changeWarn', 'web.dev.recent', 'web.dev.pin', 'web.dev.pinNotSet',
    'web.dev.setPin', 'web.dev.changePin', 'web.dev.lockNow', 'web.dev.locked', 'web.dev.lockFailed',
    'web.pin.current', 'web.pin.new', 'web.pin.changeTitle', 'web.pin.changed',
  ];
  for (const key of keys) {
    expect(Object.keys(en), `en ${key}`).toContain(key);
    expect(Object.keys(vi), `vi ${key}`).toContain(key);
  }
});
