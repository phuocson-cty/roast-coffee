import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { DEFAULT_ENGINE_OPTIONS } from '@roast/core';
import { Recorder, type RecordCommand } from '../src/recorder.js';
import { Store } from '../src/store.js';
import { tempDir } from './helpers.js';

const T0 = new Date(2026, 11, 30, 17, 0, 0).getTime();
const id = (n: number): string => `PS-20261230-0${n}`;
const stores: Store[] = [];
afterEach(() => {
  while (stores.length) stores.pop()!.close();
});

/** A roast of 300 s in the shape of the Bacco's: down from `from`, up to 229, out (26 s), and the probe is warm again. */
const ROAST: Array<[number, number, number]> = [
  [0, 219, 220], [1, 218, 220], [3, 213, 216], [6, 201, 202], [34, 110, 130], [84, 90, 118], [200, 155, 180], [294, 229, 222], [300, 229, 222], [304, 228, 220],
  [308, 227, 218], [312, 225, 214], [316, 219, 209], [319, 215, 206], [322, 216, 211], [325, 219, 218],
];
/** Readings of an empty, hot drum before the first beans and of a roast every 326 s from `first` on. */
function at(t: number, first: number): { bt: number; et: number } {
  if (t < first) return { bt: 219 + Math.round(Math.sin(t / 20)), et: 220 };
  const x = (t - first) % 326;
  const i = Math.max(1, ROAST.findIndex(([v]) => v >= x));
  const [t0, b0, e0] = ROAST[i - 1]!;
  const [t1, b1, e1] = ROAST[i]!;
  const f = (x - t0) / (t1 - t0);
  return { bt: Math.round(b0 + (b1 - b0) * f), et: Math.round(e0 + (e1 - e0) * f) };
}

function make(first = 100) {
  const store = Store.open(join(tempDir('roastd-day-'), 'roast.db'));
  stores.push(store);
  const open = (): Recorder => new Recorder({ store, engine: DEFAULT_ENGINE_OPTIONS, profileId: 'test', defaultWeightKg: () => 15, prefix: () => 'PS', log: () => {} });
  let recorder = open();
  let t = 0;
  const until = (to: number): void => {
    for (; t < to; t++) recorder.read(at(t, first), T0 + t * 1000);
  };
  const run = (cmd: RecordCommand) => recorder.apply(cmd, 'Son', T0 + t * 1000);
  const add = (lot: string, count: number, next = false) => run({ cmd: 'plan', action: 'add', lot, species: 'robusta', weightKg: 30, count, next });
  const batches = () => store.listBatches(10).reverse().map((b) => [b.lot, b.status, Math.round((b.chargeAt - T0) / 1000)]);
  const left = () => recorder.plan(T0 + t * 1000).items.map((i) => [i.lot, i.left, i.done]);
  const restart = (): void => {
    recorder.flush();
    recorder = open();
    recorder.recover(T0 + t * 1000);
  };
  return { store, until, run, add, batches, left, restart, get recorder() { return recorder; } };
}

test('a day with a plan: every batch starts by itself, the first one too, with the coffee whose turn it is', () => {
  const d = make();
  d.add('xo', 2);
  d.add('ara', 1);
  expect(d.run({ cmd: 'day', action: 'start' }).ok).toBe(true);
  d.until(100 + 326 * 3 + 30);
  const starts = d.batches().map(([, , at]) => at as number);
  expect(d.batches().map(([lot, status]) => [lot, status])).toEqual([['xo', 'dropped'], ['xo', 'dropped'], ['ara', 'dropped'], ['ara', 'roasting']]);
  starts.forEach((s, i) => expect(Math.abs(s - (100 + 326 * i))).toBeLessThanOrEqual(2));
  expect(d.left()).toEqual([['xo', 0, 2], ['ara', 0, 1]]);
  expect(d.store.getBatch(id(1))!.meta.operator).toBe('Son');
});

test('without a day the first batch waits for Charge', () => {
  const d = make();
  d.until(200);
  expect(d.batches()).toEqual([]);
});

test('a sudden order goes next, and the list goes on after it', () => {
  const d = make();
  d.add('xo', 3);
  d.run({ cmd: 'day', action: 'start' });
  d.until(300);
  d.add('ara', 1, true);
  d.until(100 + 326 * 2 + 30);
  expect(d.batches().map(([lot]) => lot)).toEqual(['xo', 'ara', 'xo']);
});

test('a bad batch goes back on the list, its beans finish the roast unrecorded, and the next batch starts by itself', () => {
  const d = make();
  d.add('xo', 2);
  d.run({ cmd: 'day', action: 'start' });
  d.until(280);
  expect(d.run({ cmd: 'abort' }).ok).toBe(true);
  expect(d.left()).toEqual([['xo', 2, 0]]);
  d.until(424);
  expect(d.batches()).toHaveLength(1); // the beans leave: nothing starts
  d.until(450);
  expect(d.batches().map(([lot, status]) => [lot, status])).toEqual([['xo', 'aborted'], ['xo', 'roasting']]);
  expect(Math.abs((d.batches()[1]![2] as number) - 426)).toBeLessThanOrEqual(2);
  expect(d.recorder.changeover()).toBeNull();
  // It is not "the press for the batch before": there was none to end.
  expect(d.run({ cmd: 'abort' }).ok).toBe(true);
});

test('the same after a bad batch without a roast day', () => {
  const d = make();
  d.until(100);
  d.run({ cmd: 'start_batch', lot: 'xo', weightKg: 30, species: 'robusta' });
  d.until(280);
  d.run({ cmd: 'abort' });
  d.until(450);
  expect(d.batches().map(([, status]) => status)).toEqual(['aborted', 'roasting']);
});

test('really another coffee: renaming the batch gives the planned one back and takes the other', () => {
  const d = make();
  d.add('xo', 1);
  d.add('ara', 1);
  d.run({ cmd: 'day', action: 'start' });
  d.until(200);
  expect(d.run({ cmd: 'update_batch', batchId: id(1), lot: 'ara' }).ok).toBe(true);
  expect(d.left()).toEqual([['xo', 1, 0], ['ara', 0, 1]]);
});

test('a change of batches that was none gives the coffee back', () => {
  const d = make();
  d.add('xo', 3);
  d.run({ cmd: 'day', action: 'start' });
  d.until(450);
  expect(d.left()).toEqual([['xo', 1, 2]]);
  expect(d.run({ cmd: 'changeover', action: 'reject' }).ok).toBe(true);
  expect(d.left()).toEqual([['xo', 2, 1]]);
});

test('the end of the day drops a batch whose beans have left, and refuses while they are in the drum', () => {
  const d = make();
  d.run({ cmd: 'day', action: 'start' });
  d.until(300);
  expect(d.run({ cmd: 'day', action: 'end' })).toMatchObject({ ok: false, reason: 'day_still_roasting' });
  d.until(420);
  expect(d.run({ cmd: 'day', action: 'end' }).ok).toBe(true);
  const b = d.store.getBatch(id(1))!;
  expect(b.meta.status).toBe('dropped');
  expect(Math.abs(b.summary!.totalSec - 300)).toBeLessThanOrEqual(2);
  expect(d.recorder.day(T0 + 420_000)).toBeNull();
});

test('the day and the plan survive a restart, and a day nobody ended is over after three quiet hours', () => {
  const d = make();
  d.add('xo', 1);
  d.run({ cmd: 'day', action: 'start' });
  d.until(50);
  d.restart();
  d.until(150);
  expect(d.batches().map(([lot]) => lot)).toEqual(['xo']);
  d.run({ cmd: 'abort' });
  expect(d.recorder.day(T0 + 3600_000)).not.toBeNull();
  expect(d.recorder.day(T0 + 4 * 3600_000)).toBeNull();
});

test('a line that is gone or empty cannot go next', () => {
  const d = make();
  d.add('xo', 1);
  d.run({ cmd: 'plan', action: 'set', id: 'c1', left: 0 });
  expect(d.run({ cmd: 'plan', action: 'next', id: 'c1' })).toMatchObject({ ok: false, reason: 'plan_item_gone' });
  d.run({ cmd: 'plan', action: 'remove', id: 'c1' });
  expect(d.run({ cmd: 'plan', action: 'set', id: 'c1', left: 2 })).toMatchObject({ ok: false, reason: 'plan_item_gone' });
});

test('one wrong reading at the start of a batch does not end it', () => {
  const d = make();
  d.run({ cmd: 'day', action: 'start' });
  d.until(110);
  d.recorder.read({ bt: 0, et: 0 }, T0 + 110_500);
  d.until(200);
  expect(d.batches().map(([, status]) => status)).toEqual(['roasting']);
});

test('the Drop of a finished batch moves along its curve, and nowhere else', () => {
  const d = make();
  d.run({ cmd: 'day', action: 'start' });
  d.until(100 + 326 + 60);
  const before = d.store.getBatch(id(1))!;
  const t = Math.round(before.events.find((e) => e.type === 'DROP')!.t) - 5;
  expect(d.run({ cmd: 'set_drop', batchId: id(1), t })).toMatchObject({ ok: true, value: { after: { kind: 'remarked', batchId: id(1) } } });
  const after = d.store.getBatch(id(1))!;
  expect(after.events.filter((e) => e.type === 'DROP')).toMatchObject([{ t, bt: 229, source: 'Son' }]);
  expect(after.meta.endedAt).toBe(after.meta.chargeAt + t * 1000);
  expect(after.summary!.totalSec).toBe(t);
  expect(d.run({ cmd: 'set_drop', batchId: id(1), t: 5 })).toMatchObject({ ok: false, reason: 'mark_out_of_range' });
  expect(d.run({ cmd: 'set_drop', batchId: id(1), t: 900 })).toMatchObject({ ok: false, reason: 'mark_out_of_range' });
  expect(d.run({ cmd: 'set_drop', batchId: id(2), t: 20 })).toMatchObject({ ok: false, code: 'INVALID_STATE' });
});

test('a Drop moved on the last batch starts no batch from the readings after it', () => {
  const d = make();
  d.run({ cmd: 'day', action: 'start' });
  d.until(100 + 317);
  expect(d.run({ cmd: 'day', action: 'end' }).ok).toBe(true);
  expect(d.run({ cmd: 'set_drop', batchId: id(1), t: 290 }).ok).toBe(true);
  d.run({ cmd: 'day', action: 'start' });
  d.until(100 + 324);
  expect(d.batches()).toHaveLength(1);
});

test('once the day is ended no batch starts by itself, also after a bad last batch', () => {
  for (const cmd of ['abort', 'drop'] as const) {
    const d = make();
    d.run({ cmd: 'day', action: 'start' });
    d.until(100 + 250);
    expect(d.run({ cmd }).ok).toBe(true);
    expect(d.run({ cmd: 'day', action: 'end' }).ok).toBe(true);
    d.until(100 + 326 + 60);
    expect(d.batches()).toHaveLength(1);
  }
});
