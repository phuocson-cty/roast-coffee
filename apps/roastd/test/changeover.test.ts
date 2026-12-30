import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { DEFAULT_ENGINE_OPTIONS, type Result } from '@roast/core';
import { Recorder, type Applied, type RecordCommand } from '../src/recorder.js';
import { Store } from '../src/store.js';
import { tempDir } from './helpers.js';

const T0 = new Date(2026, 11, 30, 17, 0, 0).getTime();
const A = 'PS-20261230-01';
const B = 'PS-20261230-02';

const stores: Store[] = [];
afterEach(() => {
  while (stores.length) stores.pop()!.close();
});

/** [t, BT, ET]: a short roast; the beans leave at 300 s and the next ones go in at 326 s, falling as on the Bacco. */
const CURVE: Array<[number, number, number]> = [
  [0, 200, 210], [60, 90, 120], [200, 155, 180], [294, 229, 222], [300, 229, 222], [301, 228, 221], [304, 228, 220], [308, 227, 218], [312, 225, 214], [316, 219, 209],
  [319, 215, 206], [322, 216, 211], [325, 219, 218], [326, 219, 220], [327, 218, 220], [329, 213, 216], [332, 201, 202], [360, 110, 130], [410, 90, 118], [500, 110, 130],
];
function at(t: number): { bt: number; et: number } {
  const i = Math.max(1, CURVE.findIndex(([x]) => x >= t));
  const [t0, b0, e0] = CURVE[i - 1]!;
  const [t1, b1, e1] = CURVE[i]!;
  const f = (t - t0) / (t1 - t0);
  return { bt: Math.round(b0 + (b1 - b0) * f), et: Math.round(e0 + (e1 - e0) * f) };
}

function make(options: { autoChangeover?: boolean } = {}) {
  const store = Store.open(join(tempDir('roastd-changeover-'), 'roast.db'));
  stores.push(store);
  const drops: string[] = [];
  const open = (): Recorder =>
    new Recorder({
      store,
      engine: DEFAULT_ENGINE_OPTIONS,
      profileId: 'test',
      defaultWeightKg: () => 15,
      prefix: () => 'PS',
      log: () => {},
      noteDrop: (id) => drops.push(id),
      noteUndrop: (id) => drops.splice(drops.indexOf(id), 1),
      ...options,
    });
  const recorder = open();
  const applied: Applied[] = [];
  const feed = (from: number, to: number): void => {
    for (let t = from; t <= to; t++) applied.push(...recorder.read(at(t), T0 + t * 1000).applied);
  };
  const run = (cmd: RecordCommand, t: number): Result<Applied> => recorder.apply(cmd, 'Son', T0 + t * 1000);
  expect(run({ cmd: 'start_batch', lot: 'xo', weightKg: 30, species: 'robusta' }, 0).ok).toBe(true);
  return { store, recorder, applied, drops, feed, run, open };
}
const ts = (store: Store, id: string): number[] => store.getBatch(id)!.samples.map((s) => s.t);
const event = (store: Store, id: string, type: string) => store.getBatch(id)!.events.find((e) => e.type === type);

test('beans out, beans in, nothing pressed: the batch ends and the next one starts, both at the right moments', () => {
  const { store, recorder, applied, drops, feed } = make();
  feed(1, 315);
  expect(recorder.changeover()).toEqual({ kind: 'out', t: 300, bt: 229 });
  expect(recorder.current().batch!.id).toBe(A);
  feed(316, 340);
  expect(applied.map((a) => [a.session!.kind, a.session!.at])).toEqual([['DROP', T0 + 300_000], ['CHARGE', T0 + 326_000]]);
  expect(drops).toEqual([A]);
  recorder.flush();

  const a = store.getBatch(A)!;
  expect(a.meta).toMatchObject({ status: 'dropped', endedAt: T0 + 300_000 });
  expect(a.summary).toMatchObject({ totalSec: 300, dropBt: 229 });
  expect(a.samples.at(-1)!.t).toBe(326);
  const b = store.getBatch(B)!;
  expect(b.meta).toMatchObject({ status: 'roasting', chargeAt: T0 + 326_000, lot: 'xo', weightKg: 30, species: 'robusta', operator: 'Son' });
  expect(event(store, B, 'CHARGE')).toMatchObject({ t: 0, bt: 219, source: 'auto' });
  expect(ts(store, B)).toEqual(Array.from({ length: 60 + 14 }, (_, i) => i - 59));
  expect(recorder.changeover()).toMatchObject({ kind: 'swapped', prevId: A, dropT: 300, dropBt: 229, chargeT: 326, chargeBt: 219, rejoin: true });
});

test('the turning point and the clock of the next batch count from its own Charge', () => {
  const { recorder, feed } = make();
  feed(1, 440);
  const tp = recorder.trace().events.find((e) => e.type === 'TP')!;
  expect(tp.t).toBeGreaterThan(80);
  expect(tp.t).toBeLessThan(90);
  expect(recorder.trace().samples.at(-1)!.t).toBe(440 - 326);
});

test('a First Crack pressed after the beans left keeps its place: the Drop follows it', () => {
  const { store, feed, run } = make();
  feed(1, 310);
  expect(run({ cmd: 'mark', event: 'FC' }, 310).ok).toBe(true);
  feed(311, 340);
  expect(event(store, A, 'DROP')!.t).toBe(311);
});

test('Drop pressed late takes the moment the beans left; the next beans then start their batch alone', () => {
  const { store, recorder, feed, run } = make();
  feed(1, 318);
  expect(run({ cmd: 'drop' }, 318).ok).toBe(true);
  expect(store.getBatch(A)!.summary).toMatchObject({ totalSec: 300, dropBt: 229 });
  feed(319, 340);
  expect(recorder.current().batch).toMatchObject({ id: B, chargeAt: T0 + 326_000 });
  const seen = recorder.changeover();
  expect(seen).toMatchObject({ kind: 'swapped', rejoin: false });
  expect(run({ cmd: 'changeover', action: 'reject' }, 340)).toMatchObject({ ok: false, reason: 'changeover_gone' });
});

test('the Drop or Abort meant for the batch before does not end the one just started', () => {
  const { recorder, feed, run } = make();
  feed(1, 333);
  expect(run({ cmd: 'drop' }, 333)).toMatchObject({ ok: false, reason: 'just_changed_over' });
  expect(run({ cmd: 'abort' }, 333)).toMatchObject({ ok: false, reason: 'just_changed_over' });
  expect(run({ cmd: 'changeover', action: 'confirm' }, 340).ok).toBe(true);
  expect(run({ cmd: 'drop' }, 341)).toMatchObject({ ok: false, reason: 'just_changed_over' });
  expect(recorder.changeover()).toBeNull();
  feed(334, 470);
  expect(run({ cmd: 'drop' }, 470).ok).toBe(true);
});

test('"still the same batch" puts both together again, without a gap, and its notes stay', () => {
  const { store, recorder, drops, feed, run } = make();
  feed(1, 340);
  run({ cmd: 'note', text: 'hi' }, 340);
  expect(run({ cmd: 'changeover', action: 'reject' }, 341).ok).toBe(true);
  feed(341, 345);
  recorder.flush();
  expect(store.getBatch(B)).toBeNull();
  expect(drops).toEqual([]);
  const a = store.getBatch(A)!;
  expect(a.meta).toMatchObject({ status: 'roasting', endedAt: null });
  expect(a.summary).toBeNull();
  expect(ts(store, A).filter((t) => t > 0)).toEqual(Array.from({ length: 345 }, (_, i) => i + 1));
  expect(event(store, A, 'DROP')).toBeUndefined();
  expect(event(store, A, 'NOTE')!.t).toBe(340);
  expect(recorder.current()).toMatchObject({ state: 'ROASTING', batch: { id: A, chargeAt: T0 } });
});

test('both times can be corrected, earlier or later; curve, marks and summary follow', () => {
  for (const [dropT, chargeT] of [[290, 320], [305, 331]] as const) {
    const { store, recorder, feed, run } = make();
    feed(1, 420);
    const tp = recorder.trace().events.find((e) => e.type === 'TP')!.t;
    expect(run({ cmd: 'changeover', action: 'adjust', dropT, chargeT }, 420).ok).toBe(true);
    feed(421, 422);
    recorder.flush();
    expect(store.getBatch(A)!.summary).toMatchObject({ totalSec: dropT, dropBt: at(dropT).bt });
    expect(ts(store, A).at(-1)).toBe(chargeT);
    expect(store.getBatch(B)!.meta.chargeAt).toBe(T0 + chargeT * 1000);
    expect(ts(store, B).filter((t) => t >= 0)).toEqual(Array.from({ length: 422 - chargeT + 1 }, (_, i) => i));
    expect(event(store, B, 'CHARGE')).toMatchObject({ t: 0, bt: at(chargeT).bt });
    expect(event(store, B, 'TP')!.t).toBe(tp + 326 - chargeT);
    expect(store.listEdits(A)).toMatchObject([{ field: 'DROP', oldValue: '300', newValue: String(dropT) }]);
    expect(recorder.changeover()).toBeNull();
  }
});

test('times out of order or past the next mark are refused', () => {
  const { recorder, feed, run } = make();
  feed(1, 420);
  for (const [dropT, chargeT] of [[330, 326], [300, 419], [100, 326]] as const) {
    expect(run({ cmd: 'changeover', action: 'adjust', dropT, chargeT }, 420), `${dropT} ${chargeT}`).toMatchObject({ ok: false, reason: 'changeover_out_of_range' });
  }
  expect(recorder.changeover()).not.toBeNull();
});

test('"not out yet" is believed until the temperature climbs again', () => {
  const { recorder, feed, run } = make();
  feed(1, 314);
  expect(run({ cmd: 'changeover', action: 'reject' }, 314).ok).toBe(true);
  feed(315, 317);
  expect(recorder.changeover()).toBeNull();
  expect(recorder.current().batch!.id).toBe(A);
});

test('a restart in between keeps the question open', () => {
  const { feed, recorder, open } = make();
  feed(1, 345);
  recorder.flush();
  const again = open();
  again.recover(T0 + 350_000);
  expect(again.changeover()).toMatchObject({ kind: 'swapped', prevId: A, dropT: 300 });
});

test('a write that fails changes nothing, and the batch goes on', () => {
  const { store, recorder, feed } = make();
  feed(1, 315);
  store.createBatch = () => {
    throw new Error('disk full');
  };
  feed(316, 340);
  expect(recorder.current()).toMatchObject({ state: 'ROASTING', batch: { id: A } });
  expect(recorder.trace().samples.at(-1)!.t).toBe(340);
  expect(event(store, A, 'DROP')).toBeUndefined();
  recorder.flush();
  expect(ts(store, A).filter((t) => t > 0)).toHaveLength(340);
});

test('switched off, nothing happens by itself', () => {
  const { recorder, feed } = make({ autoChangeover: false });
  feed(1, 340);
  expect(recorder.changeover()).toBeNull();
  expect(recorder.current().batch!.id).toBe(A);
});
