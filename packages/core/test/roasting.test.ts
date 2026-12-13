import { expect, test } from 'vitest';
import { isRoasting } from '@roast/core';

test('a batch is roasting from Charge until Drop or Abort, before and after First Crack', () => {
  expect(isRoasting('ROASTING')).toBe(true);
  expect(isRoasting('DEVELOPMENT')).toBe(true);
  expect(isRoasting('IDLE')).toBe(false);
  expect(isRoasting('SUMMARY')).toBe(false);
});
