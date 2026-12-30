import { describe, expect, it, test } from 'vitest';
import type { RoastEvent } from '@roast/core';
import type { ServerMessage, Snapshot } from '@roast/protocol';
import { Announcer, clipsFor, type VoiceCue } from '../src/voice.js';

const T0 = 1_000_000; // roastd's clock at Charge
const SKEW = 7_000; // this device's clock is ahead of it

const ev = (type: RoastEvent['type'], t: number, bt: number | null = 200.4): RoastEvent => ({ type, t, bt, et: null, source: 'auto' });
const event = (e: RoastEvent): ServerMessage => ({ type: 'event', event: e, replaced: null });
const tick = (t: number | null, bt: number | null = 150, ror: number | null = 10, at = T0 + (t ?? 0) * 1000) =>
  ({ type: 'tick', sample: { at, t, bt, et: null, ror }, state: 'ROASTING', phase: 'DRYING', dtr: null, device: {} }) as unknown as ServerMessage;
const snap = (events: RoastEvent[], firstCrackC: number | null = 195, id: string | null = 'A'): ServerMessage => ({
  type: 'snapshot',
  snapshot: { events, firstCrackC, batch: id === null ? null : { id } } as unknown as Snapshot,
});

/** Feeds a message `late` ms after roastd's second `t`. */
const at = (a: Announcer, t: number, msg: ServerMessage, late = 50): VoiceCue | null => a.handle(msg, T0 + t * 1000 + SKEW + late);

/** One reading a second with the beans rising at `ror` a minute; the seconds at which something was said. */
function rise(a: Announcer, from: number, to: number, bt: number, ror: number): Array<[number, VoiceCue]> {
  const said: Array<[number, VoiceCue]> = [];
  for (let t = from; t <= to; t++) {
    const cue = at(a, t, tick(t, bt + ((t - from) * ror) / 60, ror));
    if (cue) said.push([t, cue]);
  }
  return said;
}

describe('Announcer: the events', () => {
  it('says each main event as it comes, with its temperature rounded, and the length of the batch at Drop', () => {
    const a = new Announcer();
    at(a, 0, snap([], null, null));
    expect(at(a, 0, event(ev('CHARGE', 0, 200.4)))).toEqual({ key: 'charge', value: 200 });
    at(a, 119, tick(119));
    // The turning point is confirmed about 25 s after it was: its own time is old, the news is not.
    expect(at(a, 119, event(ev('TP', 95, 90.6)))).toEqual({ key: 'tp', value: 91 });
    expect(at(a, 285, event(ev('DRY_END', 285, 145.3)))).toBeNull(); // no tick for minutes: late
    const b = new Announcer();
    at(b, 285, tick(285));
    expect(at(b, 285, event(ev('DRY_END', 285, 145.3)))).toEqual({ key: 'dry', value: 145 });
    expect(at(b, 286, event(ev('FC', 286, null)))).toEqual({ key: 'fc', value: null });
    expect(at(b, 287, event(ev('DROP', 712, 205)))).toEqual({ key: 'drop', value: 12 });
  });

  it('says nothing for notes, gas, second crack and Abort', () => {
    const a = new Announcer();
    for (const type of ['NOTE', 'GAS_AIR', 'SC', 'ABORT'] as const) expect(at(a, 1, event(ev(type, 1)))).toBeNull();
  });

  it('says an event once per batch, also when it is marked again, and again in the next batch', () => {
    const a = new Announcer();
    at(a, 0, event(ev('CHARGE', 0)));
    expect(at(a, 1, event(ev('TP', 1)))).not.toBeNull();
    expect(at(a, 2, event(ev('TP', 2)))).toBeNull();
    at(a, 3, event(ev('CHARGE', 0)));
    expect(at(a, 4, event(ev('TP', 1)))).not.toBeNull();
  });

  it('never says what a snapshot holds, and forgets the batch before it', () => {
    const a = new Announcer();
    at(a, 0, event(ev('CHARGE', 0)));
    at(a, 1, event(ev('DRY_END', 1)));
    expect(at(a, 2, snap([ev('CHARGE', 0), ev('TP', 95)], 195, 'B'))).toBeNull();
    expect(at(a, 3, event(ev('TP', 96)))).toBeNull();
    expect(at(a, 4, event(ev('DRY_END', 285)))).not.toBeNull();
  });

  it('does not say what reached a sleeping phone late, and speaks again once it has caught up', () => {
    const a = new Announcer();
    for (let t = 0; t < 10; t++) at(a, t, tick(t));
    expect(at(a, 10, event(ev('TP', 5)), 20_000)).toBeNull();
    at(a, 40, tick(40));
    expect(at(a, 40, event(ev('DRY_END', 40)))).not.toBeNull();
  });

  it('gets over a clock that was set back', () => {
    const a = new Announcer();
    for (let t = 0; t < 40; t++) at(a, t, tick(t));
    for (let t = 40; t < 75; t++) at(a, t, tick(t, 150, 10, T0 + t * 1000 - 60_000));
    expect(at(a, 75, event(ev('DRY_END', 75)))).not.toBeNull();
  });
});

describe('Announcer: first crack is near', () => {
  const dried = (firstCrackC: number | null = 195): Announcer => {
    const a = new Announcer();
    at(a, 299, snap([ev('CHARGE', 0), ev('TP', 95), ev('DRY_END', 285)], firstCrackC));
    return a;
  };

  it('comes once, about a minute before the set temperature, after the rise held for 5 s', () => {
    const said = rise(dried(), 300, 420, 180, 10); // 195 is reached at t = 390
    expect(said).toEqual([[335, { key: 'soon' }]]);
  });

  it('is not said without the setting, before the beans are dry, after FC, or when they do not rise', () => {
    expect(rise(dried(null), 300, 420, 180, 10)).toEqual([]);
    const wet = new Announcer();
    at(wet, 299, snap([ev('CHARGE', 0), ev('TP', 95)]));
    expect(rise(wet, 300, 420, 180, 10)).toEqual([]);
    const cracked = dried();
    at(cracked, 299, event(ev('FC', 299)));
    expect(rise(cracked, 300, 420, 180, 10)).toEqual([]);
    expect(rise(dried(), 300, 420, 194, -1)).toEqual([]);
  });

  it('is not said when it is already closer than half a minute', () => {
    expect(rise(dried(), 300, 330, 192, 10)).toEqual([]);
  });

  it('is not set off by a rise that lasts only a few seconds', () => {
    const a = dried();
    expect(rise(a, 300, 303, 187, 10)).toEqual([]);
    expect(rise(a, 304, 306, 187, 2)).toEqual([]);
    expect(rise(a, 307, 310, 187, 10)).toEqual([]);
  });

  it('is not repeated after a snapshot in the same batch', () => {
    const a = dried();
    expect(rise(a, 330, 345, 185, 10)).toHaveLength(1);
    at(a, 346, snap([ev('CHARGE', 0), ev('DRY_END', 285)]));
    expect(rise(a, 347, 370, 186, 10)).toEqual([]);
  });
});

describe('clipsFor', () => {
  const clips = new Set(['charge', 'charge_at', 'degrees:200', 'degrees:145', 'dry', 'maillard', 'tp', 'fc', 'drop', 'total:12', 'soon', 'on']);
  const of = (cue: VoiceCue) => clipsFor(cue, (c) => clips.has(c));

  it('puts the sentence together', () => {
    expect(of({ key: 'charge', value: 200 })).toEqual(['charge', 'charge_at', 'degrees:200']);
    expect(of({ key: 'dry', value: 145 })).toEqual(['dry', 'degrees:145', 'maillard']);
    expect(of({ key: 'drop', value: 12 })).toEqual(['drop', 'total:12']);
    expect(of({ key: 'soon' })).toEqual(['soon']);
  });

  it('leaves out a number it has no clip for', () => {
    expect(of({ key: 'charge', value: 999 })).toEqual(['charge']);
    expect(of({ key: 'tp', value: null })).toEqual(['tp']);
    expect(of({ key: 'drop', value: 90 })).toEqual(['drop']);
  });
});

test('a First Crack taken back is said again when it is pressed again; one still there is not', () => {
  const a = new Announcer();
  const fc = (t: number): ServerMessage => ({ type: 'event', event: ev('FC', t), replaced: null });
  a.handle(snap([ev('CHARGE', 0), ev('TP', 95)]), 0);
  expect(a.handle(fc(200), 0)).toMatchObject({ key: 'fc' });
  a.handle(snap([ev('CHARGE', 0), ev('TP', 95)]), 0); // the snapshot that follows the undo
  expect(a.handle(fc(500), 0)).toMatchObject({ key: 'fc' });
  a.handle(snap([ev('CHARGE', 0), ev('TP', 95), ev('FC', 500)]), 0);
  expect(a.handle(fc(500), 0)).toBeNull();
});
