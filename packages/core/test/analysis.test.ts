import { expect, test } from 'vitest';
import { computeRor, detectTurningPoint, shouldAutoDryEnd } from '@roast/core';

const line = (n: number, f: (t: number) => number) =>
  Array.from({ length: n }, (_, t) => ({ t, bt: f(t) as number | null }));

test('RoR of a 10 °C/min ramp is 10', () => {
  expect(computeRor(line(60, (t) => 100 + t / 6), 30)).toBeCloseTo(10, 5);
});

test('RoR is the same when the times are clock seconds, as in the idle trace', () => {
  const now = Date.UTC(2026, 11, 30) / 1000;
  const s = line(60, (t) => 100 + t / 6).map((p) => ({ ...p, t: p.t + now }));
  expect(computeRor(s, 30)).toBeCloseTo(10, 5);
});

test('RoR uses only the trailing window', () => {
  const s = [...line(60, () => 100), ...line(30, (t) => 100 + t / 3).map((p) => ({ t: p.t + 60, bt: p.bt }))];
  expect(computeRor(s, 30)).toBeCloseTo(20, 1);
});

test('ignores null samples', () => {
  const s = line(40, (t) => 100 + t / 6).map((p, i) => (i % 3 === 0 ? { ...p, bt: null } : p));
  expect(computeRor(s, 30)).toBeCloseTo(10, 5);
});

test('RoR is null with fewer than 5 usable points', () => {
  expect(computeRor(line(4, (t) => t), 30)).toBeNull();
});

test('TP found at the minimum after 5 consecutive samples >= min + 1.0', () => {
  const bt = [200, 150, 120, 100, 92, 90, 90.5, 91.1, 91.5, 92, 92.6, 93.2];
  expect(detectTurningPoint(bt.map((v, t) => ({ t, bt: v })), 1.0, 5)).toEqual({ t: 5, bt: 90 });
});

test('TP not reported while the rise is shorter than 5 samples or noisy', () => {
  const bt = [100, 95, 90, 91.2, 91.3, 90.4, 91.5, 91.6, 91.7, 91.8];
  expect(detectTurningPoint(bt.map((v, t) => ({ t, bt: v })), 1.0, 5)).toBeNull();
});

test('TP ignores pre-charge samples (t < 0)', () => {
  const s = [
    { t: -2, bt: 50 },
    { t: -1, bt: 50 },
    ...[200, 150, 100, 90, 91.1, 91.2, 91.3, 91.4, 91.5].map((v, t) => ({ t, bt: v })),
  ];
  expect(detectTurningPoint(s, 1.0, 5)).toEqual({ t: 3, bt: 90 });
});

test('dry end only after TP', () => {
  expect(shouldAutoDryEnd(200, false, false, 150)).toBe(false);
  expect(shouldAutoDryEnd(150, true, false, 150)).toBe(true);
  expect(shouldAutoDryEnd(160, true, true, 150)).toBe(false);
  expect(shouldAutoDryEnd(null, true, false, 150)).toBe(false);
});

test('TP ignores a minimum that never dropped 20 °C below the charge reading (rising preheat)', () => {
  const rising = Array.from({ length: 30 }, (_, t) => ({ t, bt: 198 + (t * 4) / 60 }));
  expect(detectTurningPoint(rising, 1.0, 5)).toBeNull();
  const fall = [...rising, ...[150, 110, 95, 90, 91.1, 91.2, 91.3, 91.4, 91.5].map((v, i) => ({ t: 30 + i, bt: v }))];
  expect(detectTurningPoint(fall, 1.0, 5)).toEqual({ t: 33, bt: 90 });
});
