import { describe, expect, test } from 'vitest';
import type { BatchListItem } from '@roast/protocol/browser';
import type { BatchSummary } from '@roast/core';
import { batchRow } from '../src/review/batchRow';

const summary: BatchSummary = {
  batchId: 'PS-1',
  totalSec: 600,
  chargeBt: 200.2,
  tp: null,
  dryEnd: null,
  fc: null,
  sc: null,
  dropBt: null,
  phases: { drying: null, maillard: null, development: null },
  dtr: 20,
  weightLossPct: 16,
  gasAir: [],
  notes: [],
};

const CHARGE = Date.parse('2026-12-10T05:00:00Z');

const dropped: BatchListItem = {
  id: 'PS-1',
  lot: 'Lot A',
  weightKg: 15,
  roastedKg: 12.6,
  operator: 'an',
  profileId: 'p',
  chargeAt: CHARGE,
  endedAt: CHARGE + 600_000,
  status: 'dropped',
  summary,
};

const aborted: BatchListItem = { ...dropped, id: 'PS-2', roastedKg: null, endedAt: CHARGE + 125_000, status: 'aborted', summary: null };

describe('batchRow', () => {
  test('a dropped batch in vi', () => {
    expect(batchRow(dropped, 'vi', 'Asia/Ho_Chi_Minh')).toEqual({
      id: 'PS-1',
      lot: 'Lot A',
      date: '10/12 12:00',
      weightIn: '15,0 kg',
      weightOut: '12,6 kg',
      total: '10:00',
      dtr: '20,0%',
      loss: '16,0%',
      status: 'dropped',
    });
  });

  test('en uses decimal points', () => {
    const row = batchRow(dropped, 'en', 'UTC');
    expect(row.weightIn).toBe('15.0 kg');
    expect(row.dtr).toBe('20.0%');
    expect(row.date).toBe('10/12 05:00');
  });

  test('an aborted batch takes its time from endedAt and shows dashes', () => {
    const row = batchRow(aborted, 'vi', 'UTC');
    expect(row.total).toBe('02:05');
    expect(row.dtr).toBe('—');
    expect(row.loss).toBe('—');
    expect(row.weightOut).toBe('—');
    expect(row.status).toBe('aborted');
  });

  test('a roasting batch without an end shows a dash for the total', () => {
    expect(batchRow({ ...aborted, endedAt: null, status: 'roasting' }, 'vi', 'UTC').total).toBe('—');
  });
});
