import { expect, test } from 'vitest';
import { elapsedSeconds, formatBatchId, formatElapsed } from '@roast/core';

test('formatElapsed pads and handles hours and negatives', () => {
  expect(formatElapsed(0)).toBe('00:00');
  expect(formatElapsed(522.4)).toBe('08:42');
  expect(formatElapsed(3665)).toBe('61:05');
  expect(formatElapsed(-30)).toBe('-00:30');
});

test('formatBatchId', () => {
  expect(formatBatchId('PS', { year: 2026, month: 12, day: 7 }, 1)).toBe('PS-20261207-01');
  expect(formatBatchId('PS', { year: 2026, month: 1, day: 9 }, 100)).toBe('PS-20260109-100');
});

test('elapsedSeconds rounds to 0.1 s', () => {
  expect(elapsedSeconds(1_000_000, 1_000_000 + 12_345)).toBe(12.3);
});
