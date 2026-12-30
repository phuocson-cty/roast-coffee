import { describe, expect, it } from 'vitest';
import type { RoastEvent, Sample } from '@roast/core';
import type { DeviceStatus, LiveSample, ServerMessage, Snapshot } from '@roast/protocol';
import { appReducer, initialView, longBatchMinutes, type Action, type ViewModel } from '../src/state.js';

const device: DeviceStatus = { status: 'ok', driver: 'd', profile: 'p', port: '/dev/x', lastReadingAt: 0 };

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    state: 'IDLE',
    phase: 'IDLE',
    device,
    batch: null,
    samples: [],
    events: [],
    preview: [],
    overlay: null,
    defaults: { lot: 'L1', weightKg: 12, species: null },
    clockSynced: true,
    locale: 'vi',
    setupComplete: true,
    email: { ready: false, defaultTo: null, queued: 0 },
    summary: null,
    channels: [],
    firstCrackC: null,
    dryEndC: 150,
    warnings: [],
    ...over,
  };
}

const sample = (t: number, bt = 100 + t): Sample => ({ t, bt, et: bt + 20, ror: 5 });
const live = (t: number | null, bt = 100): LiveSample => ({ at: 1000 + (t ?? 0), t, bt, et: bt + 20, ror: 5 });
const ev = (type: RoastEvent['type'], t: number, bt: number | null = 201.4, payload?: RoastEvent['payload']): RoastEvent =>
  payload ? { type, t, bt, et: null, source: 'op', payload } : { type, t, bt, et: null, source: 'op' };

const tick = (s: LiveSample, extra: Partial<Extract<ServerMessage, { type: 'tick' }>> = {}): Action => ({
  type: 'server',
  at: 5,
  msg: { type: 'tick', sample: s, state: 'ROASTING', phase: 'DRYING', dtr: null, device, ...extra },
});

function run(v: ViewModel, ...actions: Action[]): ViewModel {
  return actions.reduce(appReducer, v);
}

describe('appReducer', () => {
  it('initialView starts disconnected, idle, Vietnamese and empty', () => {
    expect(initialView).toMatchObject({
      connected: false,
      state: 'IDLE',
      locale: 'vi',
      samples: [],
      events: [],
      preview: [],
      snapshot: null,
      message: null,
    });
  });

  it('snapshot replaces server state and keeps the message', () => {
    const before = run(initialView, { type: 'message', text: 'hi', kind: 'info', at: 3 }, { type: 'reconnecting', error: 'boom', at: 4 });
    const s = snap({
      state: 'ROASTING',
      phase: 'MAILLARD',
      samples: [sample(0), sample(1)],
      events: [ev('CHARGE', 0)],
      overlay: { batchId: 'b0', samples: [sample(0)] },
      locale: 'en',
      setupComplete: false,
      clockSynced: false,
      defaults: { lot: 'Z', weightKg: 9, species: 'arabica' },
    });
    const v = appReducer(before, { type: 'snapshot', snapshot: s, at: 10 });
    expect(v).toMatchObject({
      connected: true,
      reconnecting: false,
      connectError: null,
      state: 'ROASTING',
      phase: 'MAILLARD',
      locale: 'en',
      setupComplete: false,
      clockSynced: false,
      defaults: { lot: 'Z', weightKg: 9, species: 'arabica' },
      message: { text: 'hi', kind: 'info', at: 3 },
    });
    expect(v.snapshot).toBe(s);
    expect(v.samples).toEqual([sample(0), sample(1)]);
    expect(v.overlay).toEqual([sample(0)]);
    expect(v.live).toEqual({ at: 10, t: 1, bt: 101, et: 121, ror: 5 });
    expect(v.nowT).toBe(1);
  });

  it('snapshot carries the extra channels of the last sample into live, so their cards are filled after a reconnect', () => {
    const samples: Sample[] = [{ ...sample(0), extra: { CT: 60 } }, { ...sample(1), extra: { CT: 61, IT: null } }];
    const v = appReducer(initialView, { type: 'snapshot', snapshot: snap({ state: 'ROASTING', samples }), at: 10 });
    expect(v.live).toEqual({ at: 10, t: 1, bt: 101, et: 121, ror: 5, extra: { CT: 61, IT: null } });
  });

  it('snapshot takes live from the last preview sample when there are no samples, and a server snapshot message works too', () => {
    const p = [live(null, 90), live(null, 91)];
    const v = appReducer(initialView, { type: 'server', msg: { type: 'snapshot', snapshot: snap({ preview: p }) }, at: 1 });
    expect(v.connected).toBe(true);
    expect(v.live).toBe(p[1]);
    expect(v.overlay).toBeNull();
    expect(appReducer(initialView, { type: 'snapshot', snapshot: snap(), at: 1 }).live).toBeNull();
  });

  it('tick appends once and ignores duplicate or older t', () => {
    const v0 = appReducer(initialView, { type: 'snapshot', snapshot: snap({ state: 'ROASTING', samples: [sample(0)] }), at: 1 });
    const v1 = run(v0, tick(live(1)), tick(live(1)), tick(live(0)), tick(live(2)));
    expect(v1.samples.map((s) => s.t)).toEqual([0, 1, 2]);
    expect(v1.samples[1]).toEqual({ t: 1, bt: 100, et: 120, ror: 5 });
    expect(v1.nowT).toBe(2);
    expect(v0.samples).toHaveLength(1);
  });

  it('tick copies extra channels into the appended sample and the live reading', () => {
    const l: LiveSample = { ...live(12), extra: { CT: 142.5 } };
    const v = appReducer(initialView, tick(l));
    expect(v.samples.at(-1)!.extra).toEqual({ CT: 142.5 });
    expect(v.live!.extra).toEqual({ CT: 142.5 });
    expect(appReducer(initialView, tick(live(13))).samples[0]).not.toHaveProperty('extra');
  });

  it('tick always sets live, device, state, phase and dtr', () => {
    const dev2: DeviceStatus = { ...device, status: 'no_signal' };
    const l = live(7);
    const v = appReducer(initialView, tick(l, { state: 'DEVELOPMENT', phase: 'DEVELOPMENT', dtr: 12.5, device: dev2 }));
    expect(v).toMatchObject({ state: 'DEVELOPMENT', phase: 'DEVELOPMENT', dtr: 12.5, nowT: 7 });
    expect(v.live).toBe(l);
    expect(v.device).toBe(dev2);
  });

  it('idle tick goes to preview capped at 1800', () => {
    let v = initialView;
    for (let i = 0; i < 1805; i++) v = appReducer(v, tick(live(null, i), { state: 'IDLE', phase: 'IDLE' }));
    expect(v.preview).toHaveLength(1800);
    expect(v.preview[0]!.bt).toBe(5);
    expect(v.preview.at(-1)!.bt).toBe(1804);
    expect(v.samples).toEqual([]);
    expect(v.nowT).toBeNull();
  });

  it('event appends and does not mutate the previous events', () => {
    const v0 = appReducer(initialView, { type: 'snapshot', snapshot: snap({ events: [ev('CHARGE', 0)] }), at: 1 });
    const v1 = appReducer(v0, { type: 'server', msg: { type: 'event', event: ev('DRY_END', 240), replaced: null }, at: 2 });
    expect(v1.events.map((e) => e.type)).toEqual(['CHARGE', 'DRY_END']);
    expect(v0.events).toHaveLength(1);
  });

  it('event with replaced swaps the TP', () => {
    const v0 = appReducer(
      initialView,
      { type: 'snapshot', snapshot: snap({ events: [ev('CHARGE', 0), ev('TP', 60, 80), ev('DRY_END', 240)] }), at: 1 },
    );
    const next = ev('TP', 65, 79);
    const v1 = appReducer(v0, { type: 'server', msg: { type: 'event', event: next, replaced: ev('TP', 60, 80) }, at: 2 });
    expect(v1.events.map((e) => e.type)).toEqual(['CHARGE', 'DRY_END', 'TP']);
    expect(v1.events.filter((e) => e.type === 'TP')).toEqual([next]);
    expect(v0.events).toHaveLength(3);
  });

  it('event sets a localized message', () => {
    const fc = { type: 'server', msg: { type: 'event', event: ev('FC', 504, 201.4), replaced: null }, at: 42 } as const;
    expect(appReducer(initialView, fc).message).toEqual({ text: '[08:24] First Crack lúc 201.4°C', kind: 'info', at: 42 });
    const en = appReducer(initialView, { type: 'snapshot', snapshot: snap({ locale: 'en' }), at: 1 });
    expect(appReducer(en, fc).message?.text).toBe('[08:24] First Crack marked at 201.4°C');
  });

  it('event message uses the payload text and shows a dash for a missing temperature', () => {
    const note = ev('NOTE', 65, null, { text: 'fs1q xanh' });
    const v = appReducer(initialView, { type: 'server', msg: { type: 'event', event: note, replaced: null }, at: 1 });
    expect(v.message?.text).toBe('[01:05] Ghi chú: fs1q xanh');
    const tp = appReducer(initialView, { type: 'server', msg: { type: 'event', event: ev('TP', 65, null), replaced: null }, at: 1 });
    expect(tp.message?.text).toContain('—');
    const ga = ev('GAS_AIR', 70, 150, { gas: 2, air: 3, text: 'G2 A3' });
    expect(appReducer(initialView, { type: 'server', msg: { type: 'event', event: ga, replaced: null }, at: 1 }).message?.text).toBe(
      '[01:10] Gas/Gió: G2 A3',
    );
  });

  it('state with batch null clears samples and events', () => {
    const v0 = appReducer(initialView, {
      type: 'snapshot',
      snapshot: snap({ state: 'SUMMARY', samples: [sample(0)], events: [ev('CHARGE', 0)] }),
      at: 1,
    });
    const v1 = appReducer(v0, { type: 'server', msg: { type: 'state', state: 'IDLE', phase: 'IDLE', batch: null, summary: null }, at: 2 });
    expect(v1).toMatchObject({ state: 'IDLE', phase: 'IDLE', batch: null, summary: null, samples: [], events: [] });
  });

  it('state with a batch keeps samples and events', () => {
    const v0 = appReducer(initialView, { type: 'snapshot', snapshot: snap({ samples: [sample(0)], events: [ev('CHARGE', 0)] }), at: 1 });
    const batch = { id: 'b1' } as ViewModel['batch'];
    const v1 = appReducer(v0, { type: 'server', msg: { type: 'state', state: 'ROASTING', phase: 'DRYING', batch, summary: null }, at: 2 });
    expect(v1.batch).toBe(batch);
    expect(v1.samples).toHaveLength(1);
    expect(v1.events).toHaveLength(1);
  });

  it('disconnected, reconnecting and message actions', () => {
    const up = appReducer(initialView, { type: 'snapshot', snapshot: snap(), at: 1 });
    expect(appReducer(up, { type: 'disconnected', at: 2 }).connected).toBe(false);
    expect(appReducer(up, { type: 'reconnecting', error: 'ENOENT', at: 2 })).toMatchObject({ reconnecting: true, connectError: 'ENOENT' });
    expect(appReducer(up, { type: 'message', text: 'bad', kind: 'error', at: 9 }).message).toEqual({ text: 'bad', kind: 'error', at: 9 });
  });

  it('the view takes channels and warnings from the snapshot', () => {
    expect(initialView).toMatchObject({ channels: [], warnings: [] });
    const channels = [{ name: 'BT', label: 'BT', chart: true }, { name: 'CT', label: 'Chamber', chart: false }];
    const v = appReducer(initialView, { type: 'snapshot', snapshot: snap({ channels, warnings: ['x'] }), at: 1 });
    expect(v.channels).toEqual(channels);
    expect(v.warnings).toEqual(['x']);
    const later = appReducer(v, { type: 'snapshot', snapshot: snap(), at: 2 });
    expect(later).toMatchObject({ channels: [], warnings: [] });
  });

  it('ignores server messages it does not render', () => {
    const v = appReducer(initialView, { type: 'server', msg: { type: 'welcome', protocolVersion: 4, server: 'roastd', version: '1' }, at: 1 });
    expect(v).toBe(initialView);
  });

  it('reconnect replaces state from the new snapshot', () => {
    const v0 = appReducer(initialView, { type: 'snapshot', snapshot: snap({ state: 'ROASTING', samples: [sample(0)] }), at: 1 });
    const v1 = run(v0, tick(live(1)), tick(live(2)), tick(live(3)), { type: 'disconnected', at: 5 });
    expect(v1.samples).toHaveLength(4);
    const fresh = Array.from({ length: 10 }, (_, i) => sample(i));
    const v2 = appReducer(v1, { type: 'snapshot', snapshot: snap({ state: 'ROASTING', samples: fresh }), at: 9 });
    expect(v2.samples).toEqual(fresh);
    expect(v2.connected).toBe(true);
    expect(v2.nowT).toBe(9);
  });
});

describe('longBatchMinutes', () => {
  const at = (state: ViewModel['state'], nowT: number | null): number | null => longBatchMinutes({ state, nowT });

  it('says how long a batch has run once it passes 30 minutes without Drop', () => {
    expect(at('ROASTING', 1799)).toBeNull();
    expect(at('ROASTING', 1800)).toBe(30);
    expect(at('DEVELOPMENT', 1985)).toBe(33);
  });

  it('is silent when no batch is running or the time is unknown', () => {
    expect(at('IDLE', 4000)).toBeNull();
    expect(at('SUMMARY', 4000)).toBeNull();
    expect(at('ROASTING', null)).toBeNull();
  });
});

describe('the language of a phone', () => {
  it('a phone with its own language keeps it across snapshots, event lines included', () => {
    const v = run(
      initialView,
      { type: 'deviceLocale', locale: 'en' },
      { type: 'snapshot', snapshot: snap({ locale: 'vi' }), at: 1 },
      { type: 'snapshot', snapshot: snap({ locale: 'vi' }), at: 2 },
      { type: 'server', msg: { type: 'event', event: ev('FC', 500), replaced: null }, at: 3 },
    );
    expect(v.locale).toBe('en');
    expect(v.message?.text).toContain('First Crack');
  });

  it('a phone with no choice follows the roastery language, also when it changes', () => {
    const v = run(initialView, { type: 'snapshot', snapshot: snap({ locale: 'en' }), at: 1 });
    expect(v.locale).toBe('en');
    expect(run(v, { type: 'snapshot', snapshot: snap({ locale: 'vi' }), at: 2 }).locale).toBe('vi');
  });

  it('a roastery language this page does not have yet shows the default', () => {
    expect(run(initialView, { type: 'snapshot', snapshot: snap({ locale: 'xx' as never }), at: 1 }).locale).toBe('vi');
  });
});
