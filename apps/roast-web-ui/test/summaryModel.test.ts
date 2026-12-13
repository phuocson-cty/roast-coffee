import { describe, expect, test } from 'vitest';
import type { BatchMeta, BatchSummary, RoastEvent } from '@roast/core';
import { summaryHeading, summaryRows, timelineLines } from '../src/review/summaryModel';

const summary: BatchSummary = {
  batchId: 'PS-1',
  totalSec: 600,
  chargeBt: 200.2,
  tp: { t: 75, bt: 90.5 },
  dryEnd: { t: 270, bt: 150 },
  fc: { t: 480, bt: 196 },
  sc: null,
  dropBt: 210.4,
  phases: {
    drying: { seconds: 270, pct: 45 },
    maillard: { seconds: 210, pct: 35 },
    development: { seconds: 120, pct: 20 },
  },
  dtr: 20,
  weightLossPct: 16,
  gasAir: [],
  notes: [],
};

const meta: BatchMeta = {
  id: 'PS-1',
  lot: 'Lot A',
  weightKg: 15,
  roastedKg: 12.6,
  operator: 'an',
  profileId: 'p',
  chargeAt: 0,
  endedAt: 600_000,
  status: 'dropped',
};

const values = (s: BatchSummary, m: BatchMeta | null) => Object.fromEntries(summaryRows(s, m, 'vi').map((r) => [r.key, r.value]));

describe('summaryRows', () => {
  test('keeps the screen order and formats values for vi', () => {
    const list = summaryRows(summary, meta, 'vi');
    expect(list.map((r) => r.key)).toEqual([
      'summary.total',
      'summary.charge',
      'summary.tp',
      'summary.dryEnd',
      'summary.fc',
      'summary.sc',
      'summary.drop',
      'summary.drying',
      'summary.maillard',
      'summary.development',
      'summary.dtr',
      'summary.weightIn',
      'summary.weightOut',
      'summary.weightLoss',
    ]);
    const v = values(summary, meta);
    expect(v['summary.total']).toBe('10:00');
    expect(v['summary.charge']).toBe('200,2°C');
    expect(v['summary.tp']).toBe('01:15 90,5°C');
    expect(v['summary.drying']).toBe('04:30 45,0%');
    expect(v['summary.dtr']).toBe('20,0%');
    expect(v['summary.weightIn']).toBe('15,0 kg');
    expect(v['summary.weightOut']).toBe('12,6 kg');
    expect(v['summary.weightLoss']).toBe('16,0%');
  });

  test('a missing point or phase is a dash', () => {
    const v = values({ ...summary, tp: null, phases: { ...summary.phases, drying: null } }, meta);
    expect(v['summary.tp']).toBe('—');
    expect(v['summary.sc']).toBe('—');
    expect(v['summary.drying']).toBe('—');
  });

  test('without roasted weight there is no weightOut or weightLoss row', () => {
    const keys = summaryRows(summary, { ...meta, roastedKg: null }, 'vi').map((r) => r.key);
    expect(keys).toContain('summary.weightIn');
    expect(keys).not.toContain('summary.weightOut');
    expect(keys).not.toContain('summary.weightLoss');
  });

  test('without meta there are no weight rows', () => {
    const keys = summaryRows(summary, null, 'vi').map((r) => r.key);
    expect(keys).toHaveLength(11);
    expect(keys).not.toContain('summary.weightIn');
  });

  test('en uses decimal points', () => {
    expect(summaryRows(summary, meta, 'en').find((r) => r.key === 'summary.charge')!.value).toBe('200.2°C');
  });
});

const ev = (type: RoastEvent['type'], t: number, payload: RoastEvent['payload']): RoastEvent => ({ type, t, bt: null, et: null, source: 'an', payload });

describe('timelineLines', () => {
  const merged = {
    ...summary,
    gasAir: [ev('GAS_AIR', 30, { gas: 40, air: 30, text: 'gas 40% air 30%' })],
    notes: [ev('NOTE', 95, { text: 'first   crack soon' })],
  };

  test('merges gas/air and notes by time; gas and air are labelled numbers', () => {
    expect(timelineLines(merged, 'vi')).toEqual(['00:30 Gas 40% / Gió 30%', '01:35 first crack soon']);
    expect(timelineLines(merged, 'en')).toEqual(['00:30 Gas 40% / Air 30%', '01:35 first crack soon']);
  });

  test('only one of gas and air is shown alone', () => {
    const lines = timelineLines({ ...summary, gasAir: [ev('GAS_AIR', 10, { gas: 55.4 }), ev('GAS_AIR', 20, { air: 20 })] }, 'vi');
    expect(lines).toEqual(['00:10 Gas 55%', '00:20 Gió 20%']);
  });

  test('without numbers the typed text is used', () => {
    const lines = timelineLines({ ...summary, gasAir: [ev('GAS_AIR', 12, { text: 'gas  giảm' })] }, 'vi');
    expect(lines).toEqual(['00:12 gas giảm']);
  });

  test('no entries gives no lines', () => expect(timelineLines(summary, 'vi')).toEqual([]));
});

describe('summaryHeading', () => {
  test('id, lot, operator and the CHARGE date and time in the zone', () => {
    // 2026-12-10 02:30 UTC is 09:30 in Ho Chi Minh City
    const h = summaryHeading({ ...meta, chargeAt: Date.UTC(2026, 11, 10, 2, 30) }, 'Asia/Ho_Chi_Minh');
    expect(h).toEqual({ id: 'PS-1', lot: 'Lot A', operator: 'an', date: '10/12/2026 09:30' });
  });

  test('the zone can move the day', () => {
    const h = summaryHeading({ ...meta, chargeAt: Date.UTC(2026, 11, 10, 20, 0) }, 'Asia/Ho_Chi_Minh');
    expect(h.date).toBe('11/12/2026 03:00');
  });
});
