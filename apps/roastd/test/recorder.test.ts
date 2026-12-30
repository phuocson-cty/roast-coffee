import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { Result } from '@roast/core';
import { DEFAULT_ENGINE_OPTIONS } from '@roast/core';
import { isPlaceholderLot, Recorder, type Applied } from '../src/recorder.js';
import { Store } from '../src/store.js';
import { tempDir } from './helpers.js';

const T0 = new Date(2026, 11, 7, 8, 0, 0).getTime();

const stores: Store[] = [];
afterEach(() => {
  while (stores.length) stores.pop()!.close();
});

function make(store = Store.open(join(tempDir('roastd-recorder-'), 'roast.db'))) {
  if (!stores.includes(store)) stores.push(store);
  const logs: string[] = [];
  const recorder = new Recorder({ store, engine: DEFAULT_ENGINE_OPTIONS, profileId: 'test', defaultWeightKg: () => 15, prefix: () => 'PS', log: (m) => logs.push(m) });
  /** One reading a second, from `from` to `to` seconds after T0. */
  const feed = (from: number, to: number, bt = 100): void => {
    for (let s = from; s <= to; s++) recorder.read({ bt, et: bt + 30, extra: { CT: 90 } }, T0 + s * 1000);
  };
  return { store, recorder, logs, feed };
}

const value = (r: Result<Applied>): Applied => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
};

test('readings before CHARGE are the preview; starting a batch stores the last 60 s of them', () => {
  const { recorder, store, feed } = make();
  feed(1, 90);
  expect(recorder.trace().preview).toHaveLength(90);
  expect(recorder.trace().samples).toEqual([]);

  const applied = value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0 + 90_000));
  expect(applied.reply).toEqual({ batchId: 'PS-20261207-01' });
  expect(applied.session).toEqual({ kind: 'CHARGE', at: T0 + 90_000 });
  expect(applied.after).toEqual({ kind: 'started' });
  expect([applied.pushState, applied.pushSnapshot]).toEqual([true, true]);
  const stored = store.getBatch('PS-20261207-01')!.samples;
  expect(stored.map((s) => s.t)).toEqual(Array.from({ length: 60 }, (_, i) => i - 59));
  expect(stored[0]!.extra).toEqual({ CT: 90 });
  expect(recorder.current().state).toBe('ROASTING');
  expect(recorder.idle).toBe(false);
});

test('samples reach the store on flush', () => {
  const { recorder, store, feed } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  feed(1, 3);
  expect(store.getBatch('PS-20261207-01')!.samples).toHaveLength(0);
  recorder.flush();
  expect(store.getBatch('PS-20261207-01')!.samples.map((s) => s.t)).toEqual([1, 2, 3]);
});

test('a drop that cannot be written changes nothing, and its samples are still there for the next try', () => {
  const { recorder, store, logs, feed } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  feed(1, 3);
  const update = store.updateBatch.bind(store);
  store.updateBatch = () => {
    throw new Error('disk full');
  };
  const failed = recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 4000);
  expect(failed).toMatchObject({ ok: false, code: 'INTERNAL', message: 'disk full' });
  expect(recorder.current().state).toBe('ROASTING');
  expect(recorder.trace().events.map((e) => e.type)).toEqual(['CHARGE']);
  expect(logs.some((l) => l.includes('engine rolled back'))).toBe(true);

  store.updateBatch = update;
  const applied = value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 5000));
  expect(applied.after).toEqual({ kind: 'dropped', batchId: 'PS-20261207-01' });
  expect(store.getBatch('PS-20261207-01')!.samples.map((s) => s.t)).toEqual([1, 2, 3]);
});

test('a new recorder over the same store resumes the open batch, with the gap as missing readings', () => {
  const first = make();
  value(first.recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  first.feed(1, 10);
  first.recorder.flush();

  const second = make(first.store);
  expect(second.recorder.recover(T0 + 30_000)).toEqual({ resumedChargeAt: T0 });
  expect(second.recorder.current().state).toBe('ROASTING');
  const gap = second.recorder.trace().samples.filter((s) => s.t > 10);
  expect(gap).toHaveLength(19);
  expect(gap.every((s) => s.bt === null)).toBe(true);
});

test('a roasted weight for the batch on the summary pushes state; for an older batch only a snapshot', () => {
  const { recorder, feed } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  feed(1, 3);
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 4000));
  const onSummary = value(recorder.apply({ cmd: 'set_roasted_weight', batchId: 'PS-20261207-01', kg: 12.9 }, 'Lan', T0 + 5000));
  expect([onSummary.pushState, onSummary.pushSnapshot]).toEqual([true, true]);
  expect(onSummary.after).toEqual({ kind: 'weighed', batchId: 'PS-20261207-01' });
  expect(recorder.current().summary!.weightLossPct).toBeCloseTo(14, 6);

  value(recorder.apply({ cmd: 'dismiss_summary' }, 'Lan', T0 + 6000));
  const older = value(recorder.apply({ cmd: 'set_roasted_weight', batchId: 'PS-20261207-01', kg: 13 }, 'Lan', T0 + 7000));
  expect([older.pushState, older.pushSnapshot]).toEqual([false, true]);
});

test('a jump of two days in the readings does not stop the recording', () => {
  const { recorder, store, feed } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  feed(1, 2);
  recorder.read({ bt: 100, et: 130 }, T0 + 2 * 86_400_000);
  recorder.read({ bt: 101, et: 130 }, T0 + 2 * 86_400_000 + 1000);
  recorder.flush();
  const samples = store.getBatch('PS-20261207-01')!.samples;
  expect(samples.at(-1)).toMatchObject({ t: 172_801, bt: 101 });
});

test('a mark that cannot be written is logged, and the reading is still reported', () => {
  const { recorder, store, logs, feed } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  const insert = store.insertEvent.bind(store);
  store.insertEvent = (id, e) => {
    if (e.source === 'auto') throw new Error('disk full');
    insert(id, e);
  };
  const curve = [200, 90, 90, 92, 93, 94, 95, 96, 97, 98, 99];
  curve.forEach((bt, i) => expect(recorder.read({ bt, et: 200 }, T0 + (i + 1) * 1000).sample.t).toBe(i + 1));
  expect(recorder.trace().events.map((e) => e.type)).toContain('TP');
  expect(logs.filter((l) => l.includes('disk full'))).toHaveLength(1);
});

test('start_batch stores the species', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15, species: 'arabica' }, 'Lan', T0));
  expect(store.getBatch('PS-20261207-01')!.meta.species).toBe('arabica');
  expect(recorder.current().batch!.species).toBe('arabica');
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 1000));
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan', T0 + 2000));
  expect(store.getBatch('PS-20261207-02')!.meta.species ?? null).toBeNull();
});

test('the next lot and species are remembered after a start', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15, species: 'robusta' }, 'Lan', T0));
  expect(store.getSetting('nextLot')).toBe('Cau Dat');
  expect(store.getSetting('nextSpecies')).toBe('robusta');
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 1000));
  // A start with no species forgets the last one: the next batch is not assumed to be the same coffee.
  value(recorder.apply({ cmd: 'start_batch', lot: 'Lam Dong', weightKg: 15 }, 'Lan', T0 + 2000));
  expect(store.getSetting('nextLot')).toBe('Lam Dong');
  expect(store.getSetting('nextSpecies')).toBeNull();
});

test('a start that cannot be written remembers nothing', () => {
  const { recorder, store } = make();
  store.createBatch = () => {
    throw new Error('disk full');
  };
  expect(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15, species: 'robusta' }, 'Lan', T0).ok).toBe(false);
  expect(store.getSetting('nextLot')).toBeUndefined();
  expect(store.getSetting('nextSpecies')).toBeUndefined();
});

test("a placeholder lot (Batch-7) is not remembered and forgets the old name, but 'Batch-7 arabica' is remembered", () => {
  expect(isPlaceholderLot('Batch-7')).toBe(true);
  expect(isPlaceholderLot('Batch-12')).toBe(true);
  for (const named of ['Batch-7 arabica', 'batch-7', 'Batch-', 'Batch-7a', ' Batch-7', 'Cau Dat', '']) expect(isPlaceholderLot(named), named).toBe(false);

  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan', T0));
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 1000));
  value(recorder.apply({ cmd: 'start_batch', lot: 'Batch-7', weightKg: 15 }, 'Lan', T0 + 2000));
  expect(store.getSetting('nextLot')).toBeNull(); // the placeholder is not remembered, and the old name goes with it
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 3000));
  value(recorder.apply({ cmd: 'start_batch', lot: 'Batch-7 arabica', weightKg: 15 }, 'Lan', T0 + 4000));
  expect(store.getSetting('nextLot')).toBe('Batch-7 arabica');
});

test('a placeholder start with a species clears nextLot and keeps the species; a real lot remembers both', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15, species: 'robusta' }, 'Lan', T0));
  expect([store.getSetting('nextLot'), store.getSetting('nextSpecies')]).toEqual(['Cau Dat', 'robusta']);
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 1000));
  // The next card must not pair the old detail with the new species.
  value(recorder.apply({ cmd: 'start_batch', lot: 'Batch-2', weightKg: 15, species: 'arabica' }, 'Lan', T0 + 2000));
  expect([store.getSetting('nextLot'), store.getSetting('nextSpecies')]).toEqual([null, 'arabica']);
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 3000));
  value(recorder.apply({ cmd: 'start_batch', lot: 'Lam Dong', weightKg: 15, species: 'liberica' }, 'Lan', T0 + 4000));
  expect([store.getSetting('nextLot'), store.getSetting('nextSpecies')]).toEqual(['Lam Dong', 'liberica']);
});

// ---- update_batch ---------------------------------------------------------------------

const ID = 'PS-20261207-01';

test('update_batch changes the open batch in the engine and the store and records old and new values with who and when', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan', T0));
  const applied = value(recorder.apply({ cmd: 'update_batch', batchId: ID, lot: 'Lam Dong', species: 'arabica', weightKg: 12.5 }, 'Binh', T0 + 5000));
  expect(applied.after).toEqual({ kind: 'edited', batchId: ID });
  expect([applied.pushState, applied.pushSnapshot]).toEqual([true, true]);
  expect(recorder.current().batch).toMatchObject({ lot: 'Lam Dong', species: 'arabica', weightKg: 12.5, status: 'roasting' });
  expect(store.getBatch(ID)!.meta).toMatchObject({ lot: 'Lam Dong', species: 'arabica', weightKg: 12.5 });
  expect(store.listEdits(ID)).toEqual([
    { field: 'lot', oldValue: 'Cau Dat', newValue: 'Lam Dong', editedBy: 'Binh', at: T0 + 5000 },
    { field: 'species', oldValue: null, newValue: 'arabica', editedBy: 'Binh', at: T0 + 5000 },
    { field: 'weightKg', oldValue: '15', newValue: '12.5', editedBy: 'Binh', at: T0 + 5000 },
  ]);
});

test('an unchanged field writes no edit row, and nothing changed at all is ok with no push', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan', T0));
  value(recorder.apply({ cmd: 'update_batch', batchId: ID, lot: 'Cau Dat', weightKg: 12 }, 'Lan', T0 + 1000));
  expect(store.listEdits(ID).map((e) => e.field)).toEqual(['weightKg']);
  const same = value(recorder.apply({ cmd: 'update_batch', batchId: ID, lot: 'Cau Dat', weightKg: 12, species: null }, 'Lan', T0 + 2000));
  expect([same.pushState, same.pushSnapshot, same.after]).toEqual([false, false, undefined]);
  expect(store.listEdits(ID)).toHaveLength(1);
});

test('a species cleared with null is one edit row from the old species to null', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15, species: 'robusta' }, 'Lan', T0));
  value(recorder.apply({ cmd: 'update_batch', batchId: ID, species: null }, 'Lan', T0 + 1000));
  expect(store.listEdits(ID)).toMatchObject([{ field: 'species', oldValue: 'robusta', newValue: null }]);
  expect(store.getBatch(ID)!.meta.species ?? null).toBeNull();
  expect(recorder.current().batch!.species ?? null).toBeNull();
});

test("a dropped batch's summary is recomputed when the weight changes (weight loss follows)", () => {
  const { recorder, store, feed } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  feed(1, 3);
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 4000));
  value(recorder.apply({ cmd: 'set_roasted_weight', batchId: ID, kg: 12.9 }, 'Lan', T0 + 5000));
  expect(store.getBatch(ID)!.summary!.weightLossPct).toBeCloseTo(14, 6);
  value(recorder.apply({ cmd: 'update_batch', batchId: ID, weightKg: 14.5 }, 'Lan', T0 + 6000));
  const loss = ((14.5 - 12.9) / 14.5) * 100;
  expect(store.getBatch(ID)!.summary!.weightLossPct).toBeCloseTo(loss, 6);
  expect(recorder.current().summary!.weightLossPct).toBeCloseTo(loss, 6); // the summary on screen
  expect(recorder.current().batch!.weightKg).toBe(14.5);
});

test('an unknown batch is NOT_FOUND, and nothing to change is BAD_REQUEST', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  expect(recorder.apply({ cmd: 'update_batch', batchId: 'nope', lot: 'X' }, 'Lan', T0)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  expect(recorder.apply({ cmd: 'update_batch', batchId: ID }, 'Lan', T0)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
  expect(store.listEdits(ID)).toEqual([]);
});

test('an aborted batch can be edited', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  value(recorder.apply({ cmd: 'abort' }, 'Lan', T0 + 1000));
  const applied = value(recorder.apply({ cmd: 'update_batch', batchId: ID, lot: 'B' }, 'Lan', T0 + 2000));
  expect(applied.after).toEqual({ kind: 'edited', batchId: ID });
  expect(store.getBatch(ID)!.meta).toMatchObject({ lot: 'B', status: 'aborted' });
  expect(store.getBatch(ID)!.summary).toBeNull(); // only a dropped batch has a summary to recompute
});

test('editing the newest batch updates the next lot and species, editing an older one does not', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15, species: 'robusta' }, 'Lan', T0));
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 1000));
  value(recorder.apply({ cmd: 'start_batch', lot: 'Lam Dong', weightKg: 15, species: 'arabica' }, 'Lan', T0 + 2000));
  expect([store.getSetting('nextLot'), store.getSetting('nextSpecies')]).toEqual(['Lam Dong', 'arabica']);

  // The older batch: the next card keeps what the newest one said.
  value(recorder.apply({ cmd: 'update_batch', batchId: 'PS-20261207-01', lot: 'Old name', species: 'liberica' }, 'Lan', T0 + 3000));
  expect([store.getSetting('nextLot'), store.getSetting('nextSpecies')]).toEqual(['Lam Dong', 'arabica']);

  // The newest, still roasting: the name carries over to the next Charge.
  value(recorder.apply({ cmd: 'update_batch', batchId: 'PS-20261207-02', lot: 'Bao Loc', species: 'liberica' }, 'Lan', T0 + 4000));
  expect([store.getSetting('nextLot'), store.getSetting('nextSpecies')]).toEqual(['Bao Loc', 'liberica']);

  // The same rules as a start: a placeholder forgets the name, and no species is remembered as none.
  value(recorder.apply({ cmd: 'update_batch', batchId: 'PS-20261207-02', lot: 'Batch-9', species: null }, 'Lan', T0 + 5000));
  expect([store.getSetting('nextLot'), store.getSetting('nextSpecies')]).toEqual([null, null]);
});

test('an edit that cannot be written changes nothing and leaves no history', () => {
  const { recorder, store, logs } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan', T0));
  store.insertEdit = () => {
    throw new Error('disk full');
  };
  const failed = recorder.apply({ cmd: 'update_batch', batchId: ID, lot: 'X', weightKg: 12 }, 'Lan', T0 + 1000);
  expect(failed).toMatchObject({ ok: false, code: 'INTERNAL', message: 'disk full' });
  expect(recorder.current().batch).toMatchObject({ lot: 'Cau Dat', weightKg: 15 }); // the engine rolled back
  expect(store.getBatch(ID)!.meta).toMatchObject({ lot: 'Cau Dat', weightKg: 15 }); // and the transaction too
  expect(logs.some((l) => l.includes('engine rolled back'))).toBe(true);
});

test('a batch that is not the engine batch is edited in the store only, and the roast goes on', () => {
  const { recorder, store, feed } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 1000));
  value(recorder.apply({ cmd: 'dismiss_summary' }, 'Lan', T0 + 1500));
  value(recorder.apply({ cmd: 'start_batch', lot: 'B', weightKg: 15 }, 'Lan', T0 + 2000));
  feed(3, 5);
  const applied = value(recorder.apply({ cmd: 'update_batch', batchId: 'PS-20261207-01', weightKg: 10 }, 'Lan', T0 + 6000));
  expect(applied.pushState).toBe(false); // the batch on screen did not change
  expect(applied.pushSnapshot).toBe(true);
  expect(recorder.current().batch).toMatchObject({ id: 'PS-20261207-02', weightKg: 15 });
  expect(store.getBatch('PS-20261207-01')!.meta.weightKg).toBe(10);
  expect(recorder.current().state).toBe('ROASTING');
});

test('a weight edit of the newest batch is what the next Charge starts with; an older one, or a name-only edit, leaves it alone', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan', T0));
  value(recorder.apply({ cmd: 'drop' }, 'Lan', T0 + 1000));
  value(recorder.apply({ cmd: 'start_batch', lot: 'Lam Dong', weightKg: 15 }, 'Lan', T0 + 2000));

  value(recorder.apply({ cmd: 'update_batch', batchId: 'PS-20261207-01', weightKg: 9 }, 'Lan', T0 + 3000));
  expect(store.getSetting('lastWeightKg')).toBe(15);

  value(recorder.apply({ cmd: 'update_batch', batchId: 'PS-20261207-02', weightKg: 12.5 }, 'Lan', T0 + 4000));
  expect(store.getSetting('lastWeightKg')).toBe(12.5);
  expect(store.getSetting('nextLot')).toBe('Lam Dong'); // a weight-only edit does not touch the name

  value(recorder.apply({ cmd: 'update_batch', batchId: 'PS-20261207-02', lot: 'Bao Loc' }, 'Lan', T0 + 5000));
  expect(store.getSetting('lastWeightKg')).toBe(12.5);
});

// ---- set_mark ---------------------------------------------------------------------

/** Falls from 200 to 90 at 90 s, then half a degree a second: 150 at 210 s. */
const roastBt = (t: number): number => (t <= 90 ? 200 - (110 * t) / 90 : 90 + (t - 90) / 2);
const roast = (recorder: Recorder, from: number, to: number, start = T0): void => {
  for (let t = from; t <= to; t++) recorder.read({ bt: roastBt(t), et: 220 }, start + t * 1000);
};

test('set_mark takes back a First Crack of the running batch, fills Dry End in and keeps the history; a restart agrees', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  roast(recorder, 1, 150);
  value(recorder.apply({ cmd: 'mark', event: 'FC' }, 'Lan', T0 + 150_000));
  roast(recorder, 151, 240);
  const applied = value(recorder.apply({ cmd: 'set_mark', batchId: ID, event: 'FC', t: null }, 'Binh', T0 + 240_000));
  expect([applied.pushState, applied.pushSnapshot, applied.after]).toEqual([true, true, undefined]);
  expect(applied.reply).toMatchObject({ by: 'Binh', changes: [{ type: 'DRY_END', to: { t: 210 } }, { type: 'FC', to: null }] });
  expect(recorder.current().state).toBe('ROASTING');
  expect(store.listEdits(ID).map((e) => [e.field, e.oldValue, e.newValue, e.editedBy])).toEqual([['DRY_END', null, '210', 'Binh'], ['FC', '150', null, 'Binh']]);

  recorder.flush();
  const again = make(store).recorder;
  again.recover(T0 + 241_000);
  expect(again.current().state).toBe('ROASTING');
  expect(again.trace().events.map((e) => e.type).sort()).toEqual(['CHARGE', 'DRY_END', 'TP']);
});

test('set_mark on a dropped batch rewrites its summary, for the one on screen and for an older one', () => {
  const { recorder, store } = make();
  const batch = (start: number): void => {
    value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', start));
    roast(recorder, 1, 150, start);
    value(recorder.apply({ cmd: 'mark', event: 'FC' }, 'Lan', start + 150_000));
    roast(recorder, 151, 300, start);
    value(recorder.apply({ cmd: 'drop' }, 'Lan', start + 300_000));
  };
  batch(T0);
  const first = value(recorder.apply({ cmd: 'set_mark', batchId: ID, event: 'FC', t: 240 }, 'Binh', T0 + 310_000));
  expect(first.after).toEqual({ kind: 'remarked', batchId: ID });
  expect(recorder.current().summary).toMatchObject({ dtr: 20, fc: { t: 240, bt: 165 }, dryEnd: { t: 210 } });

  batch(T0 + 400_000);
  value(recorder.apply({ cmd: 'set_roasted_weight', batchId: ID, kg: 12 }, 'Lan', T0 + 710_000));
  const older = value(recorder.apply({ cmd: 'set_mark', batchId: ID, event: 'FC', t: 270 }, 'Binh', T0 + 720_000));
  expect(older.pushState).toBe(false);
  expect(store.getBatch(ID)!.summary).toMatchObject({ dtr: 10, weightLossPct: 20 });
  expect(recorder.current().summary).toMatchObject({ dtr: 50 }); // the one on screen is untouched
});

test('set_mark: refusals and repeats change nothing, and a failed write rolls the engine back', () => {
  const { recorder, store } = make();
  value(recorder.apply({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan', T0));
  roast(recorder, 1, 150);
  value(recorder.apply({ cmd: 'mark', event: 'FC' }, 'Lan', T0 + 150_000));
  const set = (t: number | null, batchId = ID) => recorder.apply({ cmd: 'set_mark', batchId, event: 'FC', t }, 'Lan', T0 + 151_000);
  expect(set(null, 'nope')).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  expect(set(20)).toMatchObject({ ok: false, reason: 'mark_out_of_range' });
  expect(value(set(150))).toMatchObject({ reply: { changes: [] }, pushState: false, pushSnapshot: false });
  const real = store.insertEdit.bind(store);
  store.insertEdit = () => {
    throw new Error('disk full');
  };
  expect(set(null)).toMatchObject({ ok: false, code: 'INTERNAL' });
  store.insertEdit = real;
  expect(recorder.current().state).toBe('DEVELOPMENT');
  expect(store.getBatch(ID)!.events.some((e) => e.type === 'FC')).toBe(true);
  value(recorder.apply({ cmd: 'abort' }, 'Lan', T0 + 152_000));
  expect(set(null)).toMatchObject({ ok: false, code: 'INVALID_STATE' });
});
