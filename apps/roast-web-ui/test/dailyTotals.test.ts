import { describe, expect, test } from 'vitest';
import type { BatchListItem } from '@roast/protocol/browser';
import type { BatchSummary } from '@roast/core';
import { dailyTotals } from '../src/review/dailyTotals';

const summary = (over: Partial<BatchSummary>): BatchSummary => ({
  batchId: 'x',
  totalSec: 600,
  chargeBt: 200.2,
  tp: null,
  dryEnd: null,
  fc: null,
  sc: null,
  dropBt: null,
  phases: { drying: null, maillard: null, development: null },
  dtr: null,
  weightLossPct: null,
  gasAir: [],
  notes: [],
  ...over,
});

const CHARGE = Date.parse('2026-12-10T05:00:00Z');

const item = (id: string, over: Partial<BatchListItem>): BatchListItem => ({
  id,
  lot: 'Lot A',
  weightKg: 15,
  roastedKg: null,
  operator: 'an',
  profileId: 'p',
  chargeAt: CHARGE,
  endedAt: CHARGE + 600_000,
  status: 'dropped',
  summary: null,
  ...over,
});

const three: BatchListItem[] = [
  item('A', { roastedKg: 12.6, summary: summary({ totalSec: 600, weightLossPct: 16, dtr: 20 }) }),
  item('B', { roastedKg: null, summary: summary({ totalSec: 720, weightLossPct: null, dtr: 24 }) }),
  item('C', { status: 'aborted', endedAt: CHARGE + 60_000, summary: null }),
];

describe('dailyTotals', () => {
  test('one day: counts dropped batches only and averages the present values', () => {
    const groups = dailyTotals(three, 'Asia/Ho_Chi_Minh');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.day).toBe('2026-12-10');
    expect(groups[0]!.items).toHaveLength(3);
    expect(groups[0]!.totals).toEqual({ batches: 2, kgIn: 30, kgOut: 12.6, weighed: 1, avgLossPct: 16, avgDtr: 22, avgTotalSec: 660 });
  });

  test('empty input gives no groups', () => expect(dailyTotals([], 'UTC')).toEqual([]));

  test('a day with only an aborted batch has zero batches and null averages', () => {
    const groups = dailyTotals([three[2]!], 'UTC');
    expect(groups[0]!.totals).toEqual({ batches: 0, kgIn: 0, kgOut: 0, weighed: 0, avgLossPct: null, avgDtr: null, avgTotalSec: null });
  });

  test('the time zone decides the day', () => {
    const late = item('L', { chargeAt: Date.parse('2026-12-10T23:30:00Z') });
    expect(dailyTotals([late], 'Asia/Ho_Chi_Minh')[0]!.day).toBe('2026-12-11');
    expect(dailyTotals([late], 'UTC')[0]!.day).toBe('2026-12-10');
  });

  test('groups run newest day first and keep the input order inside a day', () => {
    const d1 = item('D1', { chargeAt: Date.parse('2026-12-10T05:00:00Z') });
    const d2 = item('D2', { chargeAt: Date.parse('2026-12-09T05:00:00Z') });
    const d3 = item('D3', { chargeAt: Date.parse('2026-12-10T03:00:00Z') });
    const groups = dailyTotals([d1, d3, d2], 'UTC');
    expect(groups.map((g) => g.day)).toEqual(['2026-12-10', '2026-12-09']);
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['D1', 'D3']);
  });
});
