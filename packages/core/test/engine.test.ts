import { expect, test } from 'vitest';
import { DEFAULT_ENGINE_OPTIONS, SessionEngine, type RoastEvent } from '@roast/core';

const META = { id: 'PS-20261207-01', lot: 'Cau Dat', weightKg: 15, operator: 'Lan', profileId: 'simulator', chargeAt: 0 };

/** Roast-like curve: preheat 200 °C, dips to 90 at 90 s, then rises 0.2 °C/s. */
const curve = (t: number) => (t < 90 ? 200 - (110 * t) / 90 : 90 + (t - 90) * 0.2);

function feed(e: SessionEngine, from: number, to: number, f: (t: number) => number = curve) {
  const auto: RoastEvent[] = [];
  for (let t = from; t <= to; t++) auto.push(...e.addReading({ bt: f(t), et: f(t) + 30 }, t * 1000).autoEvents);
  return auto;
}

function started() {
  const e = new SessionEngine(DEFAULT_ENGINE_OPTIONS);
  e.addReading({ bt: 200, et: 230 }, -1000);
  const r = e.startBatch(META, []);
  if (!r.ok) throw new Error(r.message);
  return e;
}

const types = (e: SessionEngine) => e.events.map((x) => x.type);

test('liveDtr stops once the roast is over: nothing after drop, dismiss or abort', () => {
  const dropped = started();
  feed(dropped, 0, 540);
  dropped.mark('FC', 'Lan', 540_000);
  expect(dropped.liveDtr(600_000)).not.toBeNull();
  dropped.drop('Lan', 600_000);
  expect(dropped.liveDtr(700_000)).toBeNull();
  dropped.dismissSummary();
  expect(dropped.liveDtr(800_000)).toBeNull();

  const aborted = started();
  feed(aborted, 0, 540);
  aborted.mark('FC', 'Lan', 540_000);
  aborted.abort('Lan', 600_000);
  expect(aborted.liveDtr(700_000)).toBeNull();
});

test('happy path IDLE → ROASTING → DEVELOPMENT → SUMMARY → IDLE', () => {
  const e = new SessionEngine(DEFAULT_ENGINE_OPTIONS);
  expect(e.state).toBe('IDLE');
  e.addReading({ bt: 200, et: 230 }, -1000);
  expect(e.startBatch(META, []).ok).toBe(true);
  expect(e.state).toBe('ROASTING');
  feed(e, 0, 540);
  expect(e.mark('FC', 'Lan', 540_000).ok).toBe(true);
  expect(e.state).toBe('DEVELOPMENT');
  feed(e, 541, 660);
  expect(e.drop('Lan', 660_000).ok).toBe(true);
  expect(e.state).toBe('SUMMARY');
  expect(e.batch!.status).toBe('dropped');
  expect(e.batch!.endedAt).toBe(660_000);
  expect(types(e).filter((t) => t === 'CHARGE' || t === 'FC' || t === 'DROP')).toEqual(['CHARGE', 'FC', 'DROP']);
  expect(e.dismissSummary().ok).toBe(true);
  expect(e.state).toBe('IDLE');
});

test('auto TP fires once on a dip-and-rise curve; manual TP replaces it', () => {
  const e = started();
  const auto = feed(e, 0, 200);
  expect(auto.filter((x) => x.type === 'TP')).toHaveLength(1);
  expect(auto.find((x) => x.type === 'TP')!).toMatchObject({ source: 'auto', t: 90, bt: 90 });
  const r = e.mark('TP', 'Lan', 201_000);
  expect(r.ok && r.value.replaced?.source).toBe('auto');
  feed(e, 202, 220);
  expect(types(e).filter((t) => t === 'TP')).toHaveLength(1);
  expect(e.events.find((x) => x.type === 'TP')!.source).toBe('Lan');
});

test('does not auto-mark dry end before TP', () => {
  const e = started();
  feed(e, 0, 10, () => 200);
  expect(types(e)).not.toContain('DRY_END');
  expect(e.phase).toBe('DRYING');
});

test('auto dry end at 150 °C after TP', () => {
  const e = started();
  feed(e, 0, 400); // curve reaches 150 at t = 390
  const de = e.events.find((x) => x.type === 'DRY_END');
  expect(de?.source).toBe('auto');
  expect(de?.t).toBe(390);
  expect(e.phase).toBe('MAILLARD');
});

test('second FC is ALREADY_MARKED; SC before FC is INVALID_STATE; second SC is ALREADY_MARKED', () => {
  const e = started();
  feed(e, 0, 30);
  const sc = e.mark('SC', 'Lan', 30_000);
  expect(!sc.ok && sc.code).toBe('INVALID_STATE');
  expect(e.mark('FC', 'Lan', 31_000).ok).toBe(true);
  const fc2 = e.mark('FC', 'Lan', 32_000);
  expect(!fc2.ok && fc2.code).toBe('ALREADY_MARKED');
  expect(e.mark('SC', 'Lan', 33_000).ok).toBe(true);
  const sc2 = e.mark('SC', 'Lan', 34_000);
  expect(!sc2.ok && sc2.code).toBe('ALREADY_MARKED');
});

test('drop twice → second is INVALID_STATE', () => {
  const e = started();
  expect(e.drop('Lan', 10_000).ok).toBe(true);
  const again = e.drop('Minh', 11_000);
  expect(!again.ok && again.code).toBe('INVALID_STATE');
  expect(types(e).filter((t) => t === 'DROP')).toHaveLength(1);
});

test('abort returns to IDLE and batch.status is aborted', () => {
  const e = started();
  expect(e.abort('Lan', 5_000).ok).toBe(true);
  expect(e.state).toBe('IDLE');
  expect(e.batch!.status).toBe('aborted');
  expect(types(e)).toContain('ABORT');
});

test('startBatch from SUMMARY is allowed; from ROASTING it is not', () => {
  const e = started();
  const busy = e.startBatch({ ...META, id: 'X' }, []);
  expect(!busy.ok && busy.code).toBe('INVALID_STATE');
  e.drop('Lan', 10_000);
  expect(e.startBatch({ ...META, id: 'PS-20261207-02', chargeAt: 20_000 }, []).ok).toBe(true);
  expect(e.batch!.id).toBe('PS-20261207-02');
  expect(types(e)).toEqual(['CHARGE']);
});

test('events carry elapsed t, bt/et of the last reading and source', () => {
  const e = started();
  feed(e, 0, 540);
  const r = e.mark('FC', 'Lan', 540_000);
  expect(r.ok && r.value.event).toEqual({ type: 'FC', t: 540, bt: curve(540), et: curve(540) + 30, source: 'Lan' });
  expect(e.events[0]!).toMatchObject({ type: 'CHARGE', t: 0, bt: 200, et: 230, source: 'Lan' });
});

test('gas/air and notes are recorded while roasting only', () => {
  const e = started();
  expect(e.gasAir({ gas: 60, air: 3, text: '60% / air 3' }, 'Lan', 5_000).ok).toBe(true);
  expect(e.note('charge hơi sớm', 'Lan', 6_000).ok).toBe(true);
  expect(e.events.find((x) => x.type === 'GAS_AIR')!.payload).toEqual({ gas: 60, air: 3, text: '60% / air 3' });
  expect(e.events.find((x) => x.type === 'NOTE')!.payload).toEqual({ text: 'charge hơi sớm' });
  e.drop('Lan', 7_000);
  const late = e.note('x', 'Lan', 8_000);
  expect(!late.ok && late.code).toBe('INVALID_STATE');
});

test('pre-charge samples are kept with negative t', () => {
  const e = new SessionEngine(DEFAULT_ENGINE_OPTIONS);
  e.addReading({ bt: 200, et: 230 }, -1000);
  e.startBatch(META, [
    { t: -2, bt: 199, et: 229, ror: null },
    { t: -1, bt: 200, et: 230, ror: null },
  ]);
  feed(e, 0, 2);
  expect(e.samples.map((s) => s.t)).toEqual([-2, -1, 0, 1, 2]);
});

test('addReading while idle returns no sample but remembers the reading', () => {
  const e = new SessionEngine(DEFAULT_ENGINE_OPTIONS);
  expect(e.addReading({ bt: 200, et: 230 }, 0)).toEqual({ sample: null, gap: [], autoEvents: [] });
  expect(e.lastReading).toEqual({ bt: 200, et: 230 });
});

test('samples carry RoR once 5 points exist', () => {
  const e = started();
  feed(e, 0, 200);
  expect(e.samples[e.samples.length - 1]!.ror).toBeCloseTo(12, 5); // 0.2 °C/s
});

test('restore() rebuilds DEVELOPMENT state from events', () => {
  const e = new SessionEngine(DEFAULT_ENGINE_OPTIONS);
  const ev = (type: RoastEvent['type'], t: number): RoastEvent => ({ type, t, bt: 100, et: 130, source: 'Lan' });
  e.restore(
    { ...META, roastedKg: null, endedAt: null, status: 'roasting' },
    [{ t: 0, bt: 100, et: 130, ror: null }],
    [ev('CHARGE', 0), ev('TP', 90), ev('DRY_END', 300), ev('FC', 480)],
  );
  expect(e.state).toBe('DEVELOPMENT');
  expect(e.phase).toBe('DEVELOPMENT');
  expect(e.mark('SC', 'Lan', 600_000).ok).toBe(true);
});

test('liveDtr is a percent: (t - fc) / t × 100', () => {
  const e = started();
  expect(e.liveDtr(100_000)).toBeNull();
  feed(e, 0, 480);
  e.mark('FC', 'Lan', 480_000);
  expect(e.liveDtr(600_000)).toBeCloseTo(20, 10);
});

test('rollback restores state, events and samples length', () => {
  const e = started();
  feed(e, 0, 100);
  const cp = e.checkpoint();
  const before = { state: e.state, batch: e.batch, events: [...e.events], samples: e.samples.length };
  expect(e.mark('FC', 'Lan', 100_000).ok).toBe(true);
  expect(e.note('x', 'Lan', 100_500).ok).toBe(true);
  feed(e, 101, 105);
  expect(e.drop('Lan', 106_000).ok).toBe(true);
  expect(e.state).toBe('SUMMARY');
  e.rollback(cp);
  expect(e.state).toBe(before.state);
  expect(e.batch).toEqual(before.batch);
  expect(e.batch!.status).toBe('roasting');
  expect(e.events).toEqual(before.events);
  expect(e.samples).toHaveLength(before.samples);
  // the engine is usable again after a rollback
  expect(e.mark('FC', 'Lan', 107_000).ok).toBe(true);
});

test('rising preheat before the beans fall does not fake TP or dry end', () => {
  const e = started();
  const late = (t: number) => (t < 20 ? 198 + (t * 4) / 60 : curve(t - 20)); // beans fall 20 s after Start
  feed(e, 0, 200, late);
  const tp = e.events.find((x) => x.type === 'TP');
  expect(tp).toMatchObject({ source: 'auto', t: 110, bt: 90 });
  expect(e.events.some((x) => x.type === 'DRY_END')).toBe(false);
  expect(e.phase).toBe('DRYING');
});

test('a clock that jumps backwards keeps t increasing; a forward jump is null-filled', () => {
  const e = started();
  feed(e, 1, 400);
  e.addReading({ bt: 160, et: 200 }, 141_000); // clock stepped back (e.g. reboot before NTP)
  e.addReading({ bt: 160.2, et: 200 }, 142_000);
  const fc = e.mark('FC', 'Lan', 142_500);
  expect(fc.ok && fc.value.event.t).toBe(402);
  e.addReading({ bt: 175, et: 210 }, 443_000); // NTP sync jumps forward
  const ts = e.samples.map((s) => s.t);
  expect(ts.slice(398, 402)).toEqual([399, 400, 401, 402]);
  expect(ts.every((t, i) => i === 0 || t > ts[i - 1]!)).toBe(true);
  const filled = e.samples.filter((s) => s.t > 402 && s.t < 443);
  expect(filled).toHaveLength(40);
  expect(filled.every((s) => s.bt === null)).toBe(true);
  expect(e.samples.at(-1)!.t).toBe(443);
});

test('amendBatch changes the batch meta and rolls back with a checkpoint', () => {
  const e = started();
  const cp = e.checkpoint();
  const r = e.amendBatch({ lot: 'Lam Dong', species: 'arabica', weightKg: 12.5 });
  expect(r).toMatchObject({ ok: true, value: { id: 'PS-20261207-01', lot: 'Lam Dong', species: 'arabica', weightKg: 12.5, operator: 'Lan' } });
  expect(e.batch).toMatchObject({ lot: 'Lam Dong', species: 'arabica', weightKg: 12.5, status: 'roasting' });
  expect(e.state).toBe('ROASTING'); // nothing else moves

  // Only the fields given change; species null clears it.
  e.amendBatch({ species: null });
  expect(e.batch!.species ?? null).toBeNull();
  expect(e.batch).toMatchObject({ lot: 'Lam Dong', weightKg: 12.5 });

  e.rollback(cp);
  expect(e.batch).toMatchObject({ lot: 'Cau Dat', weightKg: 15 });
  expect(e.batch!.species ?? null).toBeNull();
});

test('amendBatch with no batch is INVALID_STATE, and a dropped batch can be amended', () => {
  const none = new SessionEngine(DEFAULT_ENGINE_OPTIONS);
  expect(none.amendBatch({ lot: 'X' })).toMatchObject({ ok: false, code: 'INVALID_STATE' });

  const e = started();
  feed(e, 0, 60);
  e.drop('Lan', 60_000);
  expect(e.amendBatch({ weightKg: 10 })).toMatchObject({ ok: true });
  expect(e.batch).toMatchObject({ weightKg: 10, status: 'dropped', endedAt: 60_000 });
  expect(e.state).toBe('SUMMARY');
});
