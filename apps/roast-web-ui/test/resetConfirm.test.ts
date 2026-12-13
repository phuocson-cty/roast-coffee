import { describe, expect, test } from 'vitest';
import { resetAllowed, settingsAvailability } from '../src/settings/resetConfirm';

describe('resetAllowed', () => {
  test('the exact word is allowed', () => {
    expect(resetAllowed('RESET', 'RESET')).toBe(true);
  });
  test('case and surrounding spaces do not matter', () => {
    expect(resetAllowed(' reset ', 'RESET')).toBe(true);
    expect(resetAllowed('Reset', 'RESET')).toBe(true);
  });
  test('a partial word, nothing or another word is refused', () => {
    expect(resetAllowed('RESE', 'RESET')).toBe(false);
    expect(resetAllowed('', 'RESET')).toBe(false);
    expect(resetAllowed('   ', 'RESET')).toBe(false);
    expect(resetAllowed('XOA', 'RESET')).toBe(false);
    expect(resetAllowed('RESETT', 'RESET')).toBe(false);
  });
  test('an empty word never matches, so a missing catalog entry cannot open the gate', () => {
    expect(resetAllowed('', '')).toBe(false);
    expect(resetAllowed('  ', ' ')).toBe(false);
  });
});

describe('settingsAvailability', () => {
  test('reset is refused while a roast is running', () => {
    expect(settingsAvailability('ROASTING').resetAllowed).toBe(false);
    expect(settingsAvailability('DEVELOPMENT').resetAllowed).toBe(false);
  });
  test('reset is allowed between roasts', () => {
    expect(settingsAvailability('IDLE').resetAllowed).toBe(true);
    expect(settingsAvailability('SUMMARY').resetAllowed).toBe(true);
  });
});
