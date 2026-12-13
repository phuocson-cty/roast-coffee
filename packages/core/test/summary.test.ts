import { expect, test } from 'vitest';
import { phaseSpans, summarize, type BatchMeta, type RoastEvent } from '@roast/core';

const meta: BatchMeta = {
  id: 'PS-20261207-01', lot: 'Cau Dat', weightKg: 15, roastedKg: 12.9, operator: 'Lan',
  profileId: 'simulator', chargeAt: 0, endedAt: 660_000, status: 'dropped',
};
const ev = (type: RoastEvent['type'], t: number, bt: number | null = 100, payload?: RoastEvent['payload']): RoastEvent =>
  ({ type, t, bt, et: null, source: 'Lan', ...(payload ? { payload } : {}) });

const events = [
  ev('CHARGE', 0, 200), ev('TP', 90, 90), ev('GAS_AIR', 100, 95, { gas: 60, text: '60' }), ev('DRY_END', 300, 150),
  ev('NOTE', 400, 170, { text: 'vàng đều' }), ev('FC', 540, 196), ev('DROP', 660, 205),
];

test('phase breakdown, DTR and weight loss', () => {
  const s = summarize(meta, events);
  expect(s.batchId).toBe('PS-20261207-01');
  expect(s.totalSec).toBe(660);
  expect(s.chargeBt).toBe(200);
  expect(s.tp).toEqual({ t: 90, bt: 90 });
  expect(s.dryEnd).toEqual({ t: 300, bt: 150 });
  expect(s.fc).toEqual({ t: 540, bt: 196 });
  expect(s.sc).toBeNull();
  expect(s.dropBt).toBe(205);
  expect(s.phases.drying!.seconds).toBe(300);
  expect(s.phases.drying!.pct).toBeCloseTo(45.4545, 3);
  expect(s.phases.maillard!.seconds).toBe(240);
  expect(s.phases.maillard!.pct).toBeCloseTo(36.3636, 3);
  expect(s.phases.development!.seconds).toBe(120);
  expect(s.phases.development!.pct).toBeCloseTo(18.1818, 3);
  expect(s.dtr).toBeCloseTo(18.1818, 3);
  expect(s.weightLossPct).toBeCloseTo(14.0, 6);
  expect(s.gasAir.map((e) => e.t)).toEqual([100]);
  expect(s.notes.map((e) => e.payload?.text)).toEqual(['vàng đều']);
});

test('missing dry end leaves drying and maillard null, development still computed', () => {
  const s = summarize(meta, events.filter((e) => e.type !== 'DRY_END'));
  expect(s.phases.drying).toBeNull();
  expect(s.phases.maillard).toBeNull();
  expect(s.phases.development).toEqual({ seconds: 120, pct: expect.closeTo(18.1818, 3) });
});

test('no roasted weight → weightLossPct null; no DROP → totalSec is the last event t', () => {
  const s = summarize({ ...meta, roastedKg: null }, events.filter((e) => e.type !== 'DROP'));
  expect(s.weightLossPct).toBeNull();
  expect(s.totalSec).toBe(540);
  expect(s.phases.development).toBeNull();
  expect(s.dtr).toBeNull();
});

test('phaseSpans closes the open phase at endT', () => {
  const p = phaseSpans([ev('CHARGE', 0), ev('DRY_END', 285), ev('FC', 510)], 590);
  expect(p.drying!.seconds).toBe(285);
  expect(p.drying!.pct).toBeCloseTo(48.3, 1);
  expect(p.maillard!.seconds).toBe(225);
  expect(p.maillard!.pct).toBeCloseTo(38.1, 1);
  expect(p.development!.seconds).toBe(80);
  expect(p.development!.pct).toBeCloseTo(13.55, 1);
});

test('phaseSpans before dry end', () => {
  const p = phaseSpans([ev('CHARGE', 0)], 120);
  expect(p.drying).toEqual({ seconds: 120, pct: 100 });
  expect(p.maillard).toBeNull();
  expect(p.development).toBeNull();
});

test('phaseSpans with endT 0 is all null', () => {
  expect(phaseSpans([ev('CHARGE', 0), ev('DRY_END', 285), ev('FC', 510)], 0)).toEqual({
    drying: null, maillard: null, development: null,
  });
});

test('phaseSpans without DRY_END closes drying at FC, so the spans do not overlap', () => {
  const p = phaseSpans([ev('CHARGE', 0), ev('FC', 200)], 300);
  expect(p.drying).toEqual({ seconds: 200, pct: expect.closeTo(66.667, 2) });
  expect(p.maillard).toBeNull();
  expect(p.development).toEqual({ seconds: 100, pct: expect.closeTo(33.333, 2) });
});

test('summarize still reports no drying when DRY_END is missing', () => {
  const s = summarize(meta, [ev('CHARGE', 0), ev('FC', 200), ev('DROP', 300)]);
  expect(s.phases.drying).toBeNull();
  expect(s.phases.maillard).toBeNull();
  expect(s.phases.development).toEqual({ seconds: 100, pct: expect.closeTo(33.333, 2) });
});

test('summarize with DRY_END but no FC reports drying only: maillard never closed, no development, no DTR', () => {
  const s = summarize(meta, [ev('CHARGE', 0), ev('DRY_END', 300), ev('DROP', 660)]);
  expect(s.phases.drying).toEqual({ seconds: 300, pct: expect.closeTo(45.4545, 3) });
  expect(s.phases.maillard).toBeNull();
  expect(s.phases.development).toBeNull();
  expect(s.dtr).toBeNull();
  expect(s.fc).toBeNull();
});

test('phaseSpans with DRY_END but no FC leaves maillard open to endT', () => {
  const p = phaseSpans([ev('CHARGE', 0), ev('DRY_END', 285)], 590);
  expect(p.drying).toEqual({ seconds: 285, pct: expect.closeTo(48.305, 2) });
  expect(p.maillard).toEqual({ seconds: 305, pct: expect.closeTo(51.695, 2) });
});

test('phaseSpans has no development without FC, whatever else happened', () => {
  expect(phaseSpans([ev('CHARGE', 0), ev('DRY_END', 285)], 590).development).toBeNull();
  expect(phaseSpans([ev('CHARGE', 0), ev('DRY_END', 285), ev('DROP', 560)], 590).development).toBeNull();
});
