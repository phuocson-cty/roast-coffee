import { expect, test } from 'vitest';
import { loadLanguage } from '../src/settings/language';

test('a stored language that is gone, or a browser that refuses storage, counts as no choice', () => {
  expect(loadLanguage({ getItem: () => 'en' })).toBe('en');
  expect(loadLanguage({ getItem: () => 'de' })).toBeNull();
  expect(loadLanguage({ getItem: () => { throw new Error('blocked'); } })).toBeNull();
});
