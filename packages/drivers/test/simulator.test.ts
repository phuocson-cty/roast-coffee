import { expect, test } from 'vitest';
import { detectTurningPoint } from '@roast/core';
import { BUILTIN_MACHINES_DIR, createDriver, loadProfiles, simulatedCurve } from '@roast/drivers';

test('preheat idle is steady', () => {
  const p = simulatedCurve(null);
  expect(p.bt).toBeGreaterThan(180);
  expect(p.et).toBeGreaterThan(p.bt);
});

test('curve anchors', () => {
  expect(simulatedCurve(300).bt).toBeGreaterThan(140);
  expect(simulatedCurve(300).bt).toBeLessThan(160);
  expect(simulatedCurve(570).bt).toBeGreaterThan(190);
  expect(simulatedCurve(570).bt).toBeLessThan(200);
  expect(simulatedCurve(720).bt).toBeGreaterThan(200);
  expect(simulatedCurve(720).bt).toBeLessThan(210);
});

test('detectTurningPoint finds TP between 60 and 120 s at 80–100 °C', () => {
  const s = Array.from({ length: 300 }, (_, t) => ({ t, bt: simulatedCurve(t).bt }));
  const tp = detectTurningPoint(s, 1.0, 5)!;
  expect(tp).not.toBeNull();
  expect(tp.t).toBeGreaterThanOrEqual(60);
  expect(tp.t).toBeLessThanOrEqual(120);
  expect(tp.bt).toBeGreaterThan(80);
  expect(tp.bt).toBeLessThan(100);
});

test('simulator driver follows CHARGE via onSessionEvent and returns to preheat after DROP', async () => {
  let now = 0;
  const d = createDriver('simulator', { now: () => now });
  await d.open(loadProfiles(BUILTIN_MACHINES_DIR).find((p) => p.id === 'simulator')!, 'sim');
  d.onSessionEvent!('CHARGE', 0);
  now = 300_000;
  const r = await d.read();
  expect(r.bt!).toBeGreaterThan(139);
  expect(r.bt!).toBeLessThan(161);
  d.onSessionEvent!('DROP', now);
  const idle = await d.read();
  expect(Math.abs(idle.bt! - simulatedCurve(null).bt)).toBeLessThan(0.5);
});

test('simulator read() returns a demo CT channel in 0..300', async () => {
  let now = 0;
  const d = createDriver('simulator', { now: () => now });
  await d.open(loadProfiles(BUILTIN_MACHINES_DIR).find((p) => p.id === 'simulator')!, 'sim');
  d.onSessionEvent!('CHARGE', 0);
  now = 300_000;
  const ct = (await d.read()).extra?.CT;
  expect(Number.isFinite(ct)).toBe(true);
  expect(ct!).toBeGreaterThan(0);
  expect(ct!).toBeLessThan(300);
});

test('simulator noise stays within ±0.3 °C', async () => {
  let now = 0;
  const d = createDriver('simulator', { now: () => now });
  await d.open(loadProfiles(BUILTIN_MACHINES_DIR).find((p) => p.id === 'simulator')!, 'sim');
  for (let i = 0; i < 50; i++) {
    now = i * 1000;
    const r = await d.read();
    expect(Math.abs(r.bt! - simulatedCurve(null).bt)).toBeLessThanOrEqual(0.3 + 1e-9);
  }
});

test('createDriver throws on unknown kind', () => {
  expect(() => createDriver('nope')).toThrow(/nope/);
});
