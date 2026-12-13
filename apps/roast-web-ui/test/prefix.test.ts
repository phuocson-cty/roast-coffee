import { expect, test } from 'vitest';
import { GMAIL, suggestPrefix } from '../src/settings/prefix';

test('the initials of a Vietnamese name, marks stripped', () => {
  expect(suggestPrefix('Phước Sơn')).toBe('PS');
  expect(suggestPrefix('Cà Phê Đà Lạt Roastery')).toBe('CPDLR');
});

test('an empty or symbol-only name gives PS', () => {
  expect(suggestPrefix('')).toBe('PS');
  expect(suggestPrefix('   ')).toBe('PS');
  expect(suggestPrefix('---')).toBe('PS');
});

test('a long name is cut to 8 characters', () => {
  const words = Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ');
  expect(suggestPrefix(words)).toBe('WWWWWWWW');
  expect(suggestPrefix(words)).toHaveLength(8);
});

test('digits count as initials and lower case is raised', () => {
  expect(suggestPrefix('roast 4 you')).toBe('R4Y');
});

test('the Gmail preset is smtp.gmail.com over TLS', () => {
  expect(GMAIL).toEqual({ host: 'smtp.gmail.com', port: 465, secure: true });
});
