import { expect, test } from 'vitest';
import { BATCH_LIMITS, PREFIX_PATTERN, passwordNeededAgain, SMTP_PORT_LIMITS } from '@roast/protocol/browser';

const saved = { host: 'smtp.example.com', port: 465, user: 'u', secure: true };

test('the saved password stays only while the mail account points at the same place', () => {
  expect(passwordNeededAgain(saved, { ...saved }, true)).toBe(false);
  expect(passwordNeededAgain(saved, { ...saved, host: 'other.example.com' }, true)).toBe(true);
  expect(passwordNeededAgain(saved, { ...saved, port: 587 }, true)).toBe(true);
  expect(passwordNeededAgain(saved, { ...saved, user: 'v' }, true)).toBe(true);
});

test('turning TLS off needs the password again; turning it on does not', () => {
  expect(passwordNeededAgain(saved, { ...saved, secure: false }, true)).toBe(true);
  expect(passwordNeededAgain({ ...saved, secure: false }, { ...saved, secure: true }, true)).toBe(false);
});

test('with nothing saved a password is always needed', () => {
  expect(passwordNeededAgain(saved, { ...saved }, false)).toBe(true);
  expect(passwordNeededAgain(null, saved, true)).toBe(true);
  expect(passwordNeededAgain(undefined, saved, true)).toBe(true);
});

test('the limits roastd applies', () => {
  expect(BATCH_LIMITS).toEqual({
    defaultWeightKg: { min: 0.1, max: 100, integer: false },
    dryEndC: { min: 50, max: 300, integer: false },
    firstCrackC: { min: 100, max: 300, integer: false },
    rorWindowSec: { min: 5, max: 120, integer: true },
    tpRiseC: { min: 0.1, max: 10, integer: false },
    tpConsecutive: { min: 1, max: 30, integer: true },
  });
  expect(SMTP_PORT_LIMITS).toEqual({ min: 1, max: 65535 });
  expect(['PS', 'ABCD1234'].every((p) => PREFIX_PATTERN.test(p))).toBe(true);
  expect(['', 'ps', 'ABCDE6789', 'A-B'].some((p) => PREFIX_PATTERN.test(p))).toBe(false);
});
