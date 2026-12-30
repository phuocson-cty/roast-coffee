import { expect, test } from 'vitest';
import { daySummary, dropLimits, numberOfDay, type DayBatch, type RoastEvent, type Sample } from '@roast/core';

const batch = (n: number, status: 'dropped' | 'aborted', fcBt: number | null, roastedKg: number | null): DayBatch =>
  ({ id: `PS-20261230-0${n}`, lot: 'x', weightKg: 30, roastedKg, operator: '', profileId: '', chargeAt: n, endedAt: n, status, summary: { fc: fcBt === null ? null : { t: 1, bt: fcBt } } }) as unknown as DayBatch;

test('bad batches count for nothing; the first batch and an unknown First Crack stay out of its average', () => {
  const s = daySummary([batch(1, 'dropped', 225, 25), batch(2, 'dropped', null, 26), batch(3, 'aborted', 100, null), batch(4, 'dropped', 210, null), batch(5, 'dropped', 212, null)]);
  expect(s).toMatchObject({ good: 4, bad: 1, kgIn: 120, kgOut: 51, weighed: 2, fcBt: 211, noFc: ['PS-20261230-02'], noWeight: ['PS-20261230-04', 'PS-20261230-05'] });
  expect(s.lossPct).toBeCloseTo(15);
});

test('a day with nothing in it', () => {
  expect(daySummary([])).toMatchObject({ good: 0, kgIn: 0, lossPct: null, fcBt: null });
});

test('the number of a batch in its day', () => {
  expect(numberOfDay('PS-20261230-02')).toBe('2');
});

test('the Drop lies after the last mark and not past the curve', () => {
  const events = [{ type: 'CHARGE', t: 0 }, { type: 'FC', t: 500.5 }, { type: 'DROP', t: 600 }] as RoastEvent[];
  expect(dropLimits({ events, samples: [{ t: 640.2 }] as Sample[] })).toEqual({ lo: 501, hi: 640 });
});
