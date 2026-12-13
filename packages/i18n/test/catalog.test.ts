import { expect, test } from 'vitest';
import { CATALOGS, LOCALES, decimalSeparator, en, isLocale, languageName, t, translate, vi, type MessageKey } from '@roast/i18n';

const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

test('en and vi have every key; every language has only known keys, no empty phrase and the same placeholders', () => {
  expect(Object.keys(vi).sort()).toEqual(Object.keys(en).sort());
  for (const locale of LOCALES) {
    for (const [key, phrase] of Object.entries(CATALOGS[locale])) {
      expect(Object.keys(en), `${locale} ${key}`).toContain(key);
      expect(phrase.trim(), `${locale} ${key}`).not.toBe('');
      expect(holes(phrase), `${locale} ${key}`).toEqual(holes(en[key as MessageKey]));
    }
  }
});

test('every language is registered under a proper code and has its own name', () => {
  for (const locale of LOCALES) {
    // Intl refuses or rewrites a code such as pt_BR, and the screen formats numbers with it.
    expect(Intl.getCanonicalLocales(locale), `${locale}: a code such as pt-BR, with a hyphen`).toEqual([locale]);
    const catalog: Partial<Record<MessageKey, string>> = CATALOGS[locale];
    expect(catalog['lang.name'], `${locale} lang.name`).toBeDefined();
  }
  expect(new Set(LOCALES.map(languageName)).size, 'two languages show the same name').toBe(LOCALES.length);
});

test('a missing phrase shows the English one, with its values filled in', () => {
  expect(translate({}, en, 'warn.longBatch', { n: 31 })).toBe('Batch running 31 min: forgot Drop?');
});

test('each language names itself and its decimal separator', () => {
  expect([languageName('en'), languageName('vi')]).toEqual(['English', 'Tiếng Việt']);
  expect([decimalSeparator('en'), decimalSeparator('vi')]).toEqual(['.', ',']);
  expect([isLocale('vi'), isLocale('vn'), isLocale('toString')]).toEqual([true, false, false]);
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
