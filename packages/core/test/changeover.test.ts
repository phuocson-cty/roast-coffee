import { expect, test } from 'vitest';
import { beansStillIn, detectBeansIn, detectBeansOut, type Sample } from '@roast/core';

/**
 * [t, BT, ET] read from the Bacco on 2026-12-30: 30 kg of robusta leave at 1388 s and the next batch goes in at 1414 s, with
 * nobody pressing anything. Between the listed seconds the values are interpolated, in whole degrees as the machine gives them.
 */
const BACCO: Array<[number, number, number]> = [
  [1290, 216, 217], [1335, 222, 219], [1365, 226, 221], [1382, 229, 222], [1388, 229, 222], [1389, 228, 221], [1392, 228, 220], [1396, 227, 218], [1400, 225, 214],
  [1404, 219, 209], [1407, 215, 206], [1410, 216, 211], [1413, 219, 218], [1414, 219, 220], [1415, 218, 220], [1417, 213, 216], [1420, 201, 202],
];

/** The next change of batches the same day: 20 s between the two, and no warming of the probe in between. */
const BACCO_2: Array<[number, number, number]> = [
  [1230, 215, 219], [1290, 222, 224], [1335, 229, 229], [1336, 230, 229], [1342, 230, 228], [1346, 229, 222], [1350, 228, 216], [1352, 228, 214], [1356, 224, 208],
  [1360, 218, 200], [1363, 214, 198], [1366, 204, 189], [1370, 188, 173], [1376, 169, 155], [1382, 153, 142],
];

function readings(points: ReadonlyArray<[number, number, number]>): Sample[] {
  const out: Sample[] = [];
  for (let i = 1; i < points.length; i++) {
    const [t0, b0, e0] = points[i - 1]!;
    const [t1, b1, e1] = points[i]!;
    for (let t = t0; t < t1; t++) {
      const f = (t - t0) / (t1 - t0);
      out.push({ t, bt: Math.round(b0 + (b1 - b0) * f), et: Math.round(e0 + (e1 - e0) * f), ror: null });
    }
  }
  const [t, bt, et] = points.at(-1)!;
  return [...out, { t, bt, et, ror: null }];
}

/** The first reading at which `find` answers, with what it says. */
function first<T>(samples: Sample[], find: (seen: Sample[]) => T | null): { at: number; found: T } | null {
  for (let i = 1; i <= samples.length; i++) {
    const found = find(samples.slice(0, i));
    if (found) return { at: samples[i - 1]!.t, found };
  }
  return null;
}

test('the beans leaving a real roast are seen within 15 s, at the last reading of the peak', () => {
  const seen = first(readings(BACCO), detectBeansOut)!;
  expect(seen.found).toEqual({ t: 1388, bt: 229 });
  expect(seen.at).toBeLessThanOrEqual(1403);
});

test('the next beans are seen within 6 s of going in, and not when the first ones leave', () => {
  const seen = first(readings(BACCO), (s) => detectBeansIn(s, 1388))!;
  expect(seen.found).toEqual({ t: 1414, bt: 219 });
  expect(seen.at).toBeLessThanOrEqual(1420);
});

test('a second real change, with the next beans right behind: both moments within 2 s, seen within 20 s', () => {
  const out = first(readings(BACCO_2), detectBeansOut)!;
  expect(Math.abs(out.found.t - 1343)).toBeLessThanOrEqual(2);
  expect(out.at).toBeLessThanOrEqual(1360);
  const into = first(readings(BACCO_2), (s) => detectBeansIn(s, out.found.t))!;
  expect(Math.abs(into.found.t - 1364)).toBeLessThanOrEqual(2);
  expect(into.at).toBeLessThanOrEqual(1370);
});

test('beans that go in at once, before the drum warmed the probe again, are seen by the steeper fall', () => {
  const samples = readings([[0, 229, 222], [10, 215, 206], [20, 170, 180]]);
  expect(Math.abs(first(samples, (s) => detectBeansIn(s, 0))!.found.t - 10)).toBeLessThanOrEqual(1);
});

test('a roast that slows or stalls is not beans leaving', () => {
  expect(first(readings([[0, 210, 215], [60, 216, 214], [120, 213, 205], [240, 214, 206]]), detectBeansOut)).toBeNull();
});

test('one bad reading, a lost signal or a probe that fails alone is not beans leaving', () => {
  const steady = readings([[0, 210, 215], [40, 214, 217]]);
  const with1 = steady.map((s) => (s.t === 20 ? { ...s, bt: 60, et: 60 } : s));
  expect(first(with1, detectBeansOut)).toBeNull();
  const lost = steady.map((s) => (s.t > 20 && s.t < 35 ? { ...s, bt: null, et: null } : s));
  expect(first(lost, detectBeansOut)).toBeNull();
  const probe = steady.map((s) => (s.t > 20 ? { ...s, bt: 100 } : s));
  expect(first(probe, detectBeansOut)).toBeNull();
});

test('BT above its old peak says the beans never left', () => {
  const out = { t: 10, bt: 220 };
  expect(beansStillIn([{ t: 30, bt: 220, et: 210}], out)).toBe(false);
  expect(beansStillIn([{ t: 31, bt: 221, et: 211}], out)).toBe(true);
  expect(beansStillIn([{ t: 32, bt: null, et: null}], out)).toBe(false);
});

test('a single wrong reading, down to 0, is not beans going in', () => {
  const steady = Array.from({ length: 60 }, (_, t) => ({ t, bt: 219, et: 220, ror: null }) as Sample);
  steady[40] = { ...steady[40]!, bt: 0, et: 0 };
  expect(first(steady, (s) => detectBeansIn(s, 0))).toBeNull();
});
