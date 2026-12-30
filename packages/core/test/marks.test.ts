import { describe, expect, test } from 'vitest';
import { curveAt, dryEndCrossing, editMark, markLimits, SessionEngine, type EngineOptions, type RoastEvent, type Sample } from '../src/index.js';

const OPTS: EngineOptions = { rorWindowSec: 30, tpRiseC: 1, tpConsecutive: 5, dryEndC: 150 };
/** Falls from 200 to 90 at 90 s, then rises half a degree a second: 150 at 210 s. */
const bt = (t: number): number => (t <= 90 ? 200 - (110 * t) / 90 : 90 + (t - 90) / 2);
const curve = (to: number): Sample[] => Array.from({ length: to + 1 }, (_, t) => ({ t, bt: bt(t), et: 220, ror: null }));
const ev = (type: RoastEvent['type'], t: number, source = 'Lan'): RoastEvent => ({ type, t, bt: bt(t), et: 220, source });
const types = (events: readonly RoastEvent[]) => events.map((e) => `${e.type}@${e.t}`).sort();

describe('editMark on a finished batch', () => {
  const events = [ev('CHARGE', 0), ev('TP', 90, 'auto'), ev('FC', 150), ev('SC', 260), ev('DROP', 300)];
  const c = { events, samples: curve(300), endT: 300 };
  const edit = (type: 'TP' | 'DRY_END' | 'FC' | 'SC', t: number | null, dryEndC: number | null = 150) => editMark(c, { type, t, source: 'Binh' }, { ...OPTS, dryEndC }, false);

  test('a moved mark takes its temperature from the curve and its author from the edit; the input is untouched', () => {
    const r = edit('FC', 240);
    if (!r.ok) throw new Error(r.message);
    expect(r.value.events.find((e) => e.type === 'FC')).toEqual({ type: 'FC', t: 240, bt: 165, et: 220, source: 'Binh' });
    expect(events[2]!.t).toBe(150);
  });

  test('a later First Crack fills in the Dry End the early one had stopped, where the curve crossed', () => {
    const r = edit('FC', 240);
    if (!r.ok) throw new Error(r.message);
    expect(r.value.changes.map((x) => [x.type, x.from?.t ?? null, x.to?.t ?? null, x.to?.source])).toEqual([['DRY_END', null, 210, 'auto'], ['FC', 150, 240, 'Binh']]);
  });

  test('no Dry End is filled in after First Crack, or without the temperature that marks it', () => {
    for (const r of [edit('FC', 200), edit('FC', 240, null)]) {
      if (!r.ok) throw new Error(r.message);
      expect(r.value.changes.map((x) => x.type)).toEqual(['FC']);
    }
  });

  test('First Crack taken away takes Second Crack along', () => {
    const r = edit('FC', null);
    if (!r.ok) throw new Error(r.message);
    expect(types(r.value.events)).toEqual(['CHARGE@0', 'DROP@300', 'DRY_END@210', 'TP@90']);
  });

  test('another mark taken away stays away', () => {
    const r = edit('TP', null);
    if (!r.ok) throw new Error(r.message);
    expect(r.value.changes.map((x) => x.type)).toEqual(['TP']);
  });

  test('a mark must stay strictly between its neighbours', () => {
    for (const [type, t] of [['FC', 90], ['FC', 260], ['SC', 300], ['SC', 400], ['TP', 150], ['DRY_END', 90]] as const) {
      expect(edit(type, t)).toMatchObject({ ok: false, reason: 'mark_out_of_range' });
    }
    const noFc = { ...c, events: events.filter((e) => e.type !== 'FC' && e.type !== 'SC') };
    expect(editMark(noFc, { type: 'SC', t: 250, source: 'x' }, OPTS, false).ok).toBe(false);
  });

  test('what is already so changes nothing', () => {
    for (const r of [edit('FC', 150), edit('DRY_END', null)]) expect(r).toMatchObject({ ok: true, value: { changes: [] } });
  });

  test('the limits a screen offers are the whole seconds between the neighbours', () => {
    expect(markLimits(c, 'FC')).toEqual({ lo: 91, hi: 259 });
    expect(markLimits(c, 'SC')).toEqual({ lo: 151, hi: 299 });
    expect(markLimits(c, 'TP')).toEqual({ lo: 1, hi: 149 });
    expect(markLimits({ events: [ev('CHARGE', 0), ev('TP', 90.4), ev('FC', 150.3)], endT: 200.8 }, 'DRY_END')).toEqual({ lo: 91, hi: 150 });
    expect(markLimits({ events: [ev('CHARGE', 0), ev('FC', 150.3)], endT: 200.8 }, 'FC')).toEqual({ lo: 1, hi: 200 });
  });
});

test('a gap in the curve has no temperature, and Dry End needs a turning point', () => {
  const holed = curve(20).filter((s) => s.t < 5 || s.t > 15);
  expect(curveAt(holed, 10)).toEqual({ bt: null, et: null });
  expect(curveAt(holed, 16.4).bt).toBe(bt(16));
  expect(dryEndCrossing([ev('CHARGE', 0)], curve(300), 150)).toBeNull();
});

describe('SessionEngine.setMark', () => {
  const T0 = 1_000_000;
  const at = (t: number) => T0 + t * 1000;
  const engine = (): { e: SessionEngine; run: (from: number, to: number) => void } => {
    const e = new SessionEngine(OPTS);
    e.startBatch({ id: 'A', lot: 'x', weightKg: 15, operator: 'Lan', profileId: 'p', chargeAt: T0 }, []);
    return { e, run: (from, to) => { for (let t = from; t <= to; t++) e.addReading({ bt: bt(t), et: 220 }, at(t)); } };
  };

  test('undoing an early First Crack goes back before it, and Dry End still comes by itself', () => {
    const { e, run } = engine();
    run(1, 150);
    e.mark('FC', 'Lan', at(150));
    expect(e.state).toBe('DEVELOPMENT');
    expect(e.setMark('FC', null, 'Lan', at(151)).ok).toBe(true);
    expect([e.state, e.phase]).toEqual(['ROASTING', 'DRYING']);
    run(151, 215);
    expect(e.events.find((x) => x.type === 'DRY_END')).toMatchObject({ t: 210, source: 'auto' });
    expect(e.mark('FC', 'Lan', at(216)).ok).toBe(true);
  });

  test('undone after the crossing, Dry End is put at the crossing, not at the next reading', () => {
    const { e, run } = engine();
    run(1, 150);
    e.mark('FC', 'Lan', at(150));
    run(151, 240);
    e.setMark('FC', null, 'Lan', at(240));
    run(241, 245);
    expect(e.events.filter((x) => x.type === 'DRY_END').map((x) => x.t)).toEqual([210]);
  });

  test('a mark cannot be moved past now; rollback brings marks and state back', () => {
    const { e, run } = engine();
    run(1, 200);
    e.mark('FC', 'Lan', at(200));
    expect(e.setMark('FC', 201, 'Lan', at(200)).ok).toBe(false);
    const cp = e.checkpoint();
    e.setMark('FC', null, 'Lan', at(200));
    e.rollback(cp);
    expect(e.state).toBe('DEVELOPMENT');
    expect(e.events.some((x) => x.type === 'FC')).toBe(true);
  });

  test('on the summary a mark moves and the state stays; after an abort nothing changes', () => {
    const { e, run } = engine();
    run(1, 250);
    e.mark('FC', 'Lan', at(240));
    e.drop('Lan', at(250));
    expect(e.setMark('FC', 230, 'Lan', at(400)).ok).toBe(true);
    expect(e.state).toBe('SUMMARY');
    const other = engine();
    other.run(1, 100);
    other.e.abort('Lan', at(100));
    expect(other.e.setMark('TP', 50, 'Lan', at(101)).ok).toBe(false);
  });
});
