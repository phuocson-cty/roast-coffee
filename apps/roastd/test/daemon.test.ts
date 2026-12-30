import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { Result } from '@roast/core';
import { createDriver, type ModbusChannel, type MachineProfile, type RoasterDriver } from '@roast/drivers';
import type { MachinesResult, PortInfo, ServerMessage } from '@roast/protocol';
import { loadConfig } from '../src/config.js';
import { Roastd } from '../src/daemon.js';
import { Store } from '../src/store.js';
import { FakeClock, ScriptedDriver, TEST_PROFILE, tempDir } from './helpers.js';

// 2026-12-07 08:00 local time
const T0 = new Date(2026, 11, 7, 8, 0, 0).getTime();

const running: Roastd[] = [];
const stores: Store[] = [];
afterEach(async () => {
  while (running.length) await running.pop()!.stop();
  while (stores.length) stores.pop()!.close();
});

function make(
  opts: { dir?: string; clock?: FakeClock; driver?: (c: FakeClock) => RoasterDriver; roastery?: boolean; settings?: boolean; ports?: PortInfo[]; logsDir?: string; profile?: MachineProfile; warnings?: string[]; bootId?: string; unsynced?: boolean } = {},
) {
  const dir = opts.dir ?? tempDir('roastd-daemon-');
  const clock = opts.clock ?? new FakeClock(T0);
  const config = loadConfig(join(dir, 'none.yaml'));
  config.paths.dataDir = dir;
  config.paths.logsDir = opts.logsDir ?? join(dir, 'roast-logs'); // never the real ~/roast-logs
  if (opts.roastery) config.roastery = { name: 'Phước Sơn', prefix: 'PS' };
  const store = Store.open(join(dir, 'roast.db'));
  stores.push(store);
  const driver = opts.driver ? opts.driver(clock) : new ScriptedDriver(clock);
  const exits: number[] = [];
  const configFile = join(dir, 'config.yaml');
  const synced = { value: !opts.unsynced };
  const logs: string[] = [];
  const daemon = new Roastd({
    config, store, driver, profile: opts.profile ?? TEST_PROFILE, clock, bootId: () => opts.bootId ?? 'boot-1',
    clockSynced: async () => synced.value, requestExit: () => exits.push(clock.now()), log: (m) => logs.push(m),
    ...(opts.settings
      ? { configFile, profiles: [TEST_PROFILE, { ...TEST_PROFILE, id: 'other' }] }
      : {}),
    ...(opts.ports ? { listPorts: () => opts.ports! } : {}),
    ...(opts.warnings ? { warnings: opts.warnings } : {}),
  });
  running.push(daemon);
  const msgs: ServerMessage[] = [];
  const snaps: Array<Extract<ServerMessage, { type: 'snapshot' }>> = [];
  daemon.on('tick', (m) => msgs.push(m)).on('event', (m) => msgs.push(m)).on('state', (m) => msgs.push(m));
  daemon.on('snapshot', (m) => snaps.push(m));
  return { dir, clock, config, configFile, store, driver, daemon, exits, msgs, snaps, synced, logs };
}

const okValue = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
};
const simulator = (c: FakeClock) => createDriver('simulator', { now: () => c.now() });

test('start_batch → readings → mark FC → drop persists batch, samples, events and summary', async () => {
  const { clock, store, daemon, msgs } = make({ driver: simulator });
  await daemon.start();
  await clock.advance(5000);
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(540_000);
  okValue(await daemon.handle({ cmd: 'mark', event: 'FC' }, 'Lan'));
  await clock.advance(60_000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  expect(daemon.snapshot().state).toBe('SUMMARY');
  const b = store.getBatch(batchId)!;
  expect(b.meta).toMatchObject({ status: 'dropped', lot: 'Cau Dat', weightKg: 15, operator: 'Lan', profileId: 'test' });
  expect(b.events.map((e) => e.type)).toEqual(['CHARGE', 'TP', 'DRY_END', 'FC', 'DROP']);
  expect(b.events.find((e) => e.type === 'TP')!.source).toBe('auto');
  expect(b.samples.filter((s) => s.t > 0)).toHaveLength(600);
  expect(b.summary!.fc!.t).toBe(540);
  expect(b.summary!.totalSec).toBe(600);
  expect(msgs.filter((m) => m.type === 'tick').length).toBeGreaterThanOrEqual(605);
  expect(msgs.some((m) => m.type === 'state' && m.state === 'SUMMARY' && m.summary !== null)).toBe(true);
});

test('batch id uses prefix, local date and per-day seq', async () => {
  const { clock, daemon } = make();
  await daemon.start();
  const a = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(2000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  const b = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'B', weightKg: 15 }, 'Lan')) as { batchId: string };
  expect([a.batchId, b.batchId]).toEqual(['PS-20261207-01', 'PS-20261207-02']);
});

test('pre-charge samples are the last 60 s of the idle ring with negative t', async () => {
  const { clock, store, daemon } = make();
  await daemon.start();
  await clock.advance(120_000);
  expect(daemon.snapshot().preview).toHaveLength(120);
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  const ts = store.getBatch(batchId)!.samples.map((s) => s.t);
  expect(ts).toHaveLength(60);
  expect(ts[0]).toBe(-59);
  expect(ts[59]).toBe(0);
});

test('samples are flushed every 5 s and on drop', async () => {
  const { clock, store, daemon } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  const stored = () => store.getBatch(batchId)!.samples.filter((s) => s.t > 0).length;
  await clock.advance(3000);
  expect(stored()).toBe(0);
  await clock.advance(3000);
  expect(stored()).toBeGreaterThanOrEqual(4);
  await clock.advance(1000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  expect(stored()).toBe(7);
});

test('resumes open batch after restart', async () => {
  const dir = tempDir('roastd-daemon-');
  const clock = new FakeClock(T0);
  const first = make({ dir, clock });
  await first.daemon.start();
  const { batchId } = okValue(await first.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(10_000);
  await first.daemon.stop(); // crash-like stop: batch stays 'roasting'
  running.splice(running.indexOf(first.daemon), 1);
  await clock.advance(20_000); // daemon down for 20 s; now t = 30
  const second = make({ dir, clock });
  await second.daemon.start();
  const snap = second.daemon.snapshot();
  expect(snap.state).toBe('ROASTING');
  expect(snap.batch!.id).toBe(batchId);
  const gap = snap.samples.filter((s) => s.t > 10 && s.t < 30);
  expect(gap).toHaveLength(19);
  expect(gap.every((s) => s.bt === null && s.et === null)).toBe(true);
  await clock.advance(1000);
  expect(second.daemon.snapshot().samples.at(-1)!.t).toBe(31);
});

/** A batch 400 s in when roastd stops; `wall` is what the clock says at the next start. */
async function stoppedMidRoast(wall: number) {
  const dir = tempDir('roastd-daemon-');
  const clock = new FakeClock(T0);
  const first = make({ dir, clock });
  await first.daemon.start();
  const { batchId } = okValue(await first.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(400_000);
  await first.daemon.stop();
  running.splice(running.indexOf(first.daemon), 1);
  clock.current = wall;
  return { dir, clock, batchId };
}

test('after a Pi restart with no clock, a batch is held for a minute and then aborted, its readings kept', async () => {
  const { dir, clock, batchId } = await stoppedMidRoast(T0 + 400_000); // the Pi comes back with the time of the cut
  const next = make({ dir, clock, bootId: 'boot-2', unsynced: true });
  const started = next.daemon.start();
  await clock.advance(0); // let it reach its first timer
  await clock.advance(50_000);
  expect(next.store.getBatch(batchId)!.meta.status).toBe('roasting');
  await clock.advance(12_000);
  await started;
  const b = next.store.getBatch(batchId)!;
  expect(next.daemon.snapshot().state).toBe('IDLE');
  expect(b.meta.status).toBe('aborted');
  expect(b.meta.endedAt).toBe(b.meta.chargeAt + b.samples.at(-1)!.t * 1000);
  expect(b.samples.at(-1)!.t).toBeGreaterThan(390);
  expect(b.events.at(-1)!.payload!.text).toContain('the time is unknown');
});

test.each([
  [5, 'ROASTING', 'roasting'],
  [90, 'IDLE', 'aborted'],
])('after a Pi restart, a clock that syncs while roastd waits decides by the real gap (%i minutes)', async (minutes, state, status) => {
  const { dir, clock, batchId } = await stoppedMidRoast(T0 + 400_000);
  const next = make({ dir, clock, bootId: 'boot-2', unsynced: true });
  const started = next.daemon.start();
  await clock.advance(0); // let it reach its first timer
  await clock.advance(10_000);
  clock.current += minutes * 60_000;
  next.synced.value = true;
  await clock.advance(4000);
  await started;
  expect(next.daemon.snapshot().state).toBe(state);
  expect(next.store.getBatch(batchId)!.meta.status).toBe(status);
});

test('a restart of roastd alone resumes at once, synced or not', async () => {
  const { dir, clock, batchId } = await stoppedMidRoast(T0 + 420_000);
  const next = make({ dir, clock, bootId: 'boot-1', unsynced: true });
  await next.daemon.start();
  expect(next.daemon.snapshot().state).toBe('ROASTING');
  expect(next.daemon.snapshot().batch!.id).toBe(batchId);
});

test('a clock correction during a roast is not roast time', async () => {
  const { clock, store, daemon } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(10_000);
  clock.current += 20 * 60_000;
  await clock.advance(10_000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  const b = store.getBatch(batchId)!;
  expect(b.summary!.totalSec).toBe(20);
  expect(b.samples.filter((x) => x.bt === null)).toEqual([]);
});

test('the clock stepping back before CHARGE does not put old readings into the batch as later ones', async () => {
  const { clock, store, daemon } = make();
  await daemon.start();
  await clock.advance(120_000);
  clock.current -= 3_600_000;
  await clock.advance(5000);
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(10_000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  const b = store.getBatch(batchId)!;
  expect(b.summary!.totalSec).toBe(10);
  expect(Math.min(...b.samples.map((x) => x.t))).toBeGreaterThanOrEqual(-60);
  expect(Math.max(...b.samples.map((x) => x.t))).toBeLessThanOrEqual(10);
});

test('auto-aborts a batch whose gap exceeds 30 minutes', async () => {
  const dir = tempDir('roastd-daemon-');
  const clock = new FakeClock(T0);
  const first = make({ dir, clock });
  await first.daemon.start();
  const { batchId } = okValue(await first.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(10_000);
  await first.daemon.stop();
  running.splice(running.indexOf(first.daemon), 1);
  await clock.advance(31 * 60_000);
  const second = make({ dir, clock });
  await second.daemon.start();
  expect(second.daemon.snapshot().state).toBe('IDLE');
  const b = second.store.getBatch(batchId)!;
  expect(b.meta.status).toBe('aborted');
  expect(b.events.at(-1)).toMatchObject({ type: 'NOTE', source: 'auto', payload: { text: 'auto-aborted: roastd was down 31 min' } });
});

test('set_roasted_weight recomputes weightLossPct for a past batch', async () => {
  const { clock, store, daemon, msgs } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(5000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  okValue(await daemon.handle({ cmd: 'set_roasted_weight', batchId, kg: 12.9 }, 'Lan'));
  expect(store.getBatch(batchId)!.summary!.weightLossPct).toBeCloseTo(14, 6);
  expect(daemon.snapshot().summary!.weightLossPct).toBeCloseTo(14, 6);
  expect(daemon.snapshot().batch!.roastedKg).toBe(12.9);
  expect(msgs.at(-1)).toMatchObject({ type: 'state', state: 'SUMMARY' });
  const missing = await daemon.handle({ cmd: 'set_roasted_weight', batchId: 'nope', kg: 1 }, 'Lan');
  expect(!missing.ok && missing.code).toBe('NOT_FOUND');
});

test('restart-pending exits only when the batch closes', async () => {
  const { clock, dir, daemon, exits } = make();
  await daemon.start();
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan'));
  writeFileSync(join(dir, 'restart-pending'), '');
  await clock.advance(5000);
  expect(exits).toHaveLength(0);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  await clock.advance(2000);
  expect(exits).toHaveLength(1);
  expect(existsSync(join(dir, 'restart-pending'))).toBe(false);
});

test('a pending restart waits for the next tick so the drop result reaches the client', async () => {
  const { clock, dir, daemon, exits } = make();
  await daemon.start();
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan'));
  writeFileSync(join(dir, 'restart-pending'), '');
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  expect(exits).toHaveLength(0);
  await clock.advance(1000);
  expect(exits).toHaveLength(1);
});

test('a leftover restart flag is removed at start', async () => {
  const dir = tempDir('roastd-daemon-');
  writeFileSync(join(dir, 'restart-pending'), '');
  const { daemon, exits, clock } = make({ dir });
  await daemon.start();
  await clock.advance(2000);
  expect(existsSync(join(dir, 'restart-pending'))).toBe(false);
  expect(exits).toHaveLength(0);
});

test('extra channels from the driver reach the tick before CHARGE and during a batch', async () => {
  const { clock, daemon, driver, msgs } = make();
  (driver as ScriptedDriver).fallback = { bt: 100, et: 130, extra: { CT: 100 } };
  await daemon.start();
  await clock.advance(3000);
  const ticks = () => msgs.filter((m) => m.type === 'tick') as Array<Extract<ServerMessage, { type: 'tick' }>>;
  const idle = ticks().filter((m) => m.sample.t === null);
  expect(idle.length).toBeGreaterThan(0);
  expect(idle.at(-1)!.sample.extra).toEqual({ CT: 100 });
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan'));
  await clock.advance(3000);
  const running = ticks().filter((m) => m.sample.t !== null && m.sample.t > 0);
  expect(running.length).toBeGreaterThan(0);
  expect(running.at(-1)!.sample.extra).toEqual({ CT: 100 });
});

test('the pre-charge samples keep their extra channels in the stored batch', async () => {
  const { clock, store, daemon, driver } = make();
  (driver as ScriptedDriver).fallback = { bt: 100, et: 130, extra: { CT: 100 } };
  await daemon.start();
  await clock.advance(3000);
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  const preCharge = store.getBatch(batchId)!.samples.filter((s) => s.t <= 0);
  expect(preCharge.length).toBeGreaterThan(0);
  expect(preCharge.map((s) => s.extra)).toEqual(preCharge.map(() => ({ CT: 100 })));
});

test('driver CHARGE/DROP hooks are called', async () => {
  const { clock, daemon, driver } = make();
  await daemon.start();
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan'));
  await clock.advance(1000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  const events = (driver as ScriptedDriver).calls.filter((c) => c.op === 'event').map((c) => c.detail);
  expect(events).toEqual(['CHARGE', 'DROP']);
});

test('snapshot defaults use count+1 and last weight; setupComplete follows roastery', async () => {
  const { clock, daemon } = make({ roastery: true });
  await daemon.start();
  expect(daemon.snapshot().defaults).toEqual({ lot: 'Batch-1', weightKg: 15, species: null });
  expect(daemon.snapshot().setupComplete).toBe(true);
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'Batch-1', weightKg: 12.5 }, 'Lan'));
  await clock.advance(1000);
  okValue(await daemon.handle({ cmd: 'abort' }, 'Lan'));
  expect(daemon.snapshot().defaults).toEqual({ lot: 'Batch-2', weightKg: 12.5, species: null });
  expect(daemon.snapshot().batch).toBeNull();
});

test('the snapshot defaults carry the last named lot, species and weight', async () => {
  const { clock, daemon, dir } = make();
  await daemon.start();
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 11.5, species: 'liberica' }, 'Lan'));
  await clock.advance(1000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  expect(daemon.snapshot().defaults).toEqual({ lot: 'Cau Dat', weightKg: 11.5, species: 'liberica' });
  // A placeholder name is not carried and forgets the old one: the counter goes on, with this batch's species.
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'Batch-2', weightKg: 12, species: 'robusta' }, 'Lan'));
  await clock.advance(1000);
  okValue(await daemon.handle({ cmd: 'abort' }, 'Lan'));
  expect(daemon.snapshot().defaults).toEqual({ lot: 'Batch-3', weightKg: 12, species: 'robusta' });
  // It survives a restart: it is in the store.
  await daemon.stop();
  const again = make({ dir });
  await again.daemon.start();
  expect(again.daemon.snapshot().defaults).toEqual({ lot: 'Batch-3', weightKg: 12, species: 'robusta' });
});

test('a failing store write on start_batch leaves the engine IDLE', async () => {
  const { clock, store, daemon, msgs, driver } = make();
  await daemon.start();
  await clock.advance(3000);
  store.createBatch = () => {
    throw new Error('disk full');
  };
  const before = msgs.length;
  const r = await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan');
  expect(!r.ok && r.code).toBe('INTERNAL');
  expect(!r.ok && r.message).toBe('disk full');
  expect(daemon.snapshot().state).toBe('IDLE');
  expect(daemon.snapshot().batch).toBeNull();
  expect(store.countBatches()).toBe(0);
  expect(msgs.slice(before).filter((m) => m.type === 'event' || m.type === 'state')).toEqual([]);
  expect((driver as ScriptedDriver).calls.filter((c) => c.op === 'event')).toEqual([]);
});

test('a failing store write on drop keeps the batch roasting', async () => {
  const { clock, store, daemon, msgs, driver } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(3000);
  const before = msgs.length;
  const eventsBefore = daemon.snapshot().events.length;
  const orig = store.updateBatch.bind(store);
  store.updateBatch = () => {
    throw new Error('disk full');
  };
  const r = await daemon.handle({ cmd: 'drop' }, 'Lan');
  expect(!r.ok && r.code).toBe('INTERNAL');
  expect(daemon.snapshot().state).toBe('ROASTING');
  expect(daemon.snapshot().batch!.status).toBe('roasting');
  expect(daemon.snapshot().events).toHaveLength(eventsBefore);
  expect(store.getBatch(batchId)!.events.map((e) => e.type)).toEqual(['CHARGE']); // the DROP row was rolled back
  expect(store.getBatch(batchId)!.meta.status).toBe('roasting');
  expect(msgs.slice(before).filter((m) => m.type === 'event' || m.type === 'state')).toEqual([]);
  expect((driver as ScriptedDriver).calls.filter((c) => c.op === 'event').map((c) => c.detail)).toEqual(['CHARGE']);
  // the samples the failed drop tried to flush are not lost, and the batch can still be dropped
  store.updateBatch = orig;
  await clock.advance(1000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  expect(store.getBatch(batchId)!.samples.filter((s) => s.t > 0)).toHaveLength(4);
  expect(store.getBatch(batchId)!.meta.status).toBe('dropped');
});

test('a restart in SUMMARY keeps the summary until dismissed', async () => {
  const dir = tempDir('roastd-daemon-');
  const clock = new FakeClock(T0);
  const first = make({ dir, clock });
  await first.daemon.start();
  const { batchId } = okValue(await first.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(5000);
  okValue(await first.daemon.handle({ cmd: 'drop' }, 'Lan'));
  await first.daemon.stop();
  running.splice(running.indexOf(first.daemon), 1);
  await clock.advance(60_000);

  const second = make({ dir, clock });
  await second.daemon.start();
  const snap = second.daemon.snapshot();
  expect(snap.state).toBe('SUMMARY');
  expect(snap.batch!.id).toBe(batchId);
  expect(snap.summary).not.toBeNull();
  expect(snap.summary!.batchId).toBe(batchId);
  okValue(await second.daemon.handle({ cmd: 'dismiss_summary' }, 'Lan'));
  await second.daemon.stop();
  running.splice(running.indexOf(second.daemon), 1);

  const third = make({ dir, clock });
  await third.daemon.start();
  expect(third.daemon.snapshot().state).toBe('IDLE');
  expect(third.daemon.snapshot().summary).toBeNull();
});

test('a summary older than 12 hours is not restored after a restart', async () => {
  const dir = tempDir('roastd-daemon-');
  const clock = new FakeClock(T0);
  const first = make({ dir, clock });
  await first.daemon.start();
  okValue(await first.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan'));
  await clock.advance(5000);
  okValue(await first.daemon.handle({ cmd: 'drop' }, 'Lan'));
  await first.daemon.stop();
  running.splice(running.indexOf(first.daemon), 1);
  await clock.advance(12 * 3600_000 + 1000);
  const second = make({ dir, clock });
  await second.daemon.start();
  expect(second.daemon.snapshot().state).toBe('IDLE');
});

test('overlay setting resolves to the stored batch samples', async () => {
  const { clock, daemon } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(3000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  okValue(await daemon.handle({ cmd: 'set_overlay', batchId }, 'Lan'));
  expect(daemon.snapshot().overlay!.batchId).toBe(batchId);
  expect(daemon.snapshot().overlay!.samples.length).toBeGreaterThan(0);
  const bad = await daemon.handle({ cmd: 'set_overlay', batchId: 'nope' }, 'Lan');
  expect(!bad.ok && bad.code).toBe('NOT_FOUND');
});

test('list_machines returns profiles and ports, and changes nothing', async () => {
  const ports = [{ path: '/dev/ttyUSB0', vid: '0403', pid: '6001', label: 'usb-FTDI_FT232R-if00-port0' }];
  const { daemon, snaps, store } = make({ settings: true, ports });
  await daemon.start();
  const before = snaps.length;
  const r = okValue(await daemon.handle({ cmd: 'list_machines' }, 'Lan')) as MachinesResult;
  expect(r.ports).toEqual(ports);
  expect(r.profiles.map((p) => p.id)).toEqual([TEST_PROFILE.id, 'other']);
  expect(r.profiles[0]).toEqual({ id: TEST_PROFILE.id, name: TEST_PROFILE.name, manufacturer: TEST_PROFILE.manufacturer });
  expect(snaps.length).toBe(before);
  expect(store.getSetting('overlayBatchId')).toBeUndefined();
});

test('list_machines without profiles or a port lister still answers', async () => {
  const { daemon } = make();
  await daemon.start();
  const r = okValue(await daemon.handle({ cmd: 'list_machines' }, 'Lan')) as MachinesResult;
  expect(r.profiles).toEqual([]);
  expect(Array.isArray(r.ports)).toBe(true);
});

const restartFlag = (dir: string) => join(dir, 'restart-pending');

test('get_settings reports the config without secrets, and update_settings is read-only without a config file', async () => {
  const { daemon } = make();
  await daemon.start();
  expect(okValue(await daemon.handle({ cmd: 'get_settings' }, 'Lan'))).toMatchObject({
    locale: 'vi',
    roastery: null,
    smtp: null,
    smtpPasswordSet: false,
  });
  const r = await daemon.handle({ cmd: 'update_settings', patch: { locale: 'en' } }, 'Lan');
  expect(r).toEqual({ ok: false, code: 'INTERNAL', message: 'settings are read-only', reason: 'settings_read_only' });
});

test('update_settings sets setupComplete and broadcasts a snapshot', async () => {
  const { daemon, snaps, configFile } = make({ settings: true });
  await daemon.start();
  expect(daemon.snapshot()).toMatchObject({ setupComplete: false, locale: 'vi' });
  const r = okValue(
    await daemon.handle(
      { cmd: 'update_settings', patch: { locale: 'en', roastery: { name: 'Phước Sơn', prefix: 'PSC' }, batch: { defaultWeightKg: 12 } } },
      'Lan',
    ),
  ) as { settings: { locale: string; roastery: unknown; batch: { defaultWeightKg: number } }; restartRequired: boolean };
  expect(r.restartRequired).toBe(false);
  expect(r.settings).toMatchObject({ locale: 'en', roastery: { name: 'Phước Sơn', prefix: 'PSC' }, batch: { defaultWeightKg: 12 } });
  expect(snaps).toHaveLength(1);
  expect(snaps[0]!.snapshot).toMatchObject({ setupComplete: true, locale: 'en', defaults: { weightKg: 12 } });
  expect(daemon.snapshot().setupComplete).toBe(true);
  expect(existsSync(configFile)).toBe(true);
  // the new prefix is used for the next batch id
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 12 }, 'Lan')) as { batchId: string };
  expect(batchId).toBe('PSC-20261207-01');
  expect(okValue(await daemon.handle({ cmd: 'get_settings' }, 'Lan'))).toMatchObject({ locale: 'en' });
});

test('an invalid settings patch is a BAD_REQUEST naming the field and broadcasts nothing', async () => {
  const { daemon, snaps, dir } = make({ settings: true });
  await daemon.start();
  const r = await daemon.handle({ cmd: 'update_settings', patch: { roastery: { name: 'X', prefix: 'no good' } } }, 'Lan');
  expect(!r.ok && r.code).toBe('BAD_REQUEST');
  expect(!r.ok && r.message).toMatch(/^roastery\.prefix: /);
  const unknown = await daemon.handle({ cmd: 'update_settings', patch: { machine: { profile: 'nope' } } }, 'Lan');
  expect(!unknown.ok && unknown.code).toBe('BAD_REQUEST');
  expect(snaps).toHaveLength(0);
  expect(existsSync(restartFlag(dir))).toBe(false);
});

test('changing machine or dryEndC replies restartRequired and exits on the next idle tick', async () => {
  const { clock, daemon, dir, exits, config, snaps } = make({ settings: true });
  await daemon.start();
  const first = okValue(await daemon.handle({ cmd: 'update_settings', patch: { locale: 'en' } }, 'Lan')) as { restartRequired: boolean };
  expect(first.restartRequired).toBe(false);
  expect(existsSync(restartFlag(dir))).toBe(false);

  const r = okValue(await daemon.handle({ cmd: 'update_settings', patch: { batch: { dryEndC: 160 } } }, 'Lan')) as {
    restartRequired: boolean;
    settings: { batch: { dryEndC: number } };
  };
  expect(r.restartRequired).toBe(true);
  expect(r.settings.batch.dryEndC).toBe(160); // get_settings shows what the file now says
  expect(config.batch.dryEndC).toBe(150); // the running engine keeps its own value until the restart
  expect(existsSync(restartFlag(dir))).toBe(true);
  expect(exits).toHaveLength(0); // the reply goes out first
  expect(snaps).toHaveLength(2);
  await clock.advance(1000);
  expect(exits).toHaveLength(1);
  expect(existsSync(restartFlag(dir))).toBe(false);
});

test('a machine change waits for the batch to close before the restart', async () => {
  const { clock, daemon, exits } = make({ settings: true });
  await daemon.start();
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan'));
  const r = okValue(await daemon.handle({ cmd: 'update_settings', patch: { machine: { profile: 'other' } } }, 'Lan')) as {
    restartRequired: boolean;
  };
  expect(r.restartRequired).toBe(true);
  await clock.advance(3000);
  expect(exits).toHaveLength(0);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  await clock.advance(1000);
  expect(exits).toHaveLength(1);
});

test('start_batch broadcasts a snapshot with the CHARGE event and pre-charge samples', async () => {
  const { clock, daemon, snaps, store } = make();
  await daemon.start();
  await clock.advance(5000);
  expect(snaps).toHaveLength(0);
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan'));
  expect(snaps).toHaveLength(1);
  const s = snaps[0]!.snapshot;
  expect(s.state).toBe('ROASTING');
  expect(s.events.map((e) => e.type)).toEqual(['CHARGE']);
  expect(s.samples.length).toBe(5);
  expect(s.samples.every((x) => x.t <= 0)).toBe(true);
  expect(s.batch!.lot).toBe('A');

  // a failing start emits nothing
  okValue(await daemon.handle({ cmd: 'abort' }, 'Lan'));
  const before = snaps.length;
  store.createBatch = () => {
    throw new Error('disk full');
  };
  const r = await daemon.handle({ cmd: 'start_batch', lot: 'B', weightKg: 15 }, 'Lan');
  expect(r.ok).toBe(false);
  expect(snaps).toHaveLength(before);
});

test('drop, abort, dismiss_summary and set_roasted_weight each broadcast a snapshot', async () => {
  const { clock, daemon, snaps } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(3000);
  snaps.length = 0;
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  expect(snaps.map((m) => m.snapshot.state)).toEqual(['SUMMARY']);
  okValue(await daemon.handle({ cmd: 'set_roasted_weight', batchId, kg: 12.5 }, 'Lan'));
  expect(snaps).toHaveLength(2);
  expect(snaps[1]!.snapshot.summary!.weightLossPct).not.toBeNull();
  okValue(await daemon.handle({ cmd: 'dismiss_summary' }, 'Lan'));
  expect(snaps.map((m) => m.snapshot.state)).toEqual(['SUMMARY', 'SUMMARY', 'IDLE']);
  okValue(await daemon.handle({ cmd: 'start_batch', lot: 'B', weightKg: 15 }, 'Lan'));
  await clock.advance(1000);
  okValue(await daemon.handle({ cmd: 'abort' }, 'Lan'));
  expect(snaps.map((m) => m.snapshot.state)).toEqual(['SUMMARY', 'SUMMARY', 'IDLE', 'ROASTING', 'IDLE']);
  // a rejected command broadcasts nothing
  const n = snaps.length;
  expect((await daemon.handle({ cmd: 'drop' }, 'Lan')).ok).toBe(false);
  expect((await daemon.handle({ cmd: 'set_roasted_weight', batchId: 'nope', kg: 1 }, 'Lan')).ok).toBe(false);
  expect(snaps).toHaveLength(n);
});

test('set_overlay broadcasts a snapshot with the overlay', async () => {
  const { clock, daemon, snaps } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await clock.advance(3000);
  okValue(await daemon.handle({ cmd: 'drop' }, 'Lan'));
  snaps.length = 0;
  okValue(await daemon.handle({ cmd: 'set_overlay', batchId }, 'Lan'));
  expect(snaps).toHaveLength(1);
  expect(snaps[0]!.snapshot.overlay!.batchId).toBe(batchId);
  expect((await daemon.handle({ cmd: 'set_overlay', batchId: 'nope' }, 'Lan')).ok).toBe(false);
  expect(snaps).toHaveLength(1);
  okValue(await daemon.handle({ cmd: 'set_overlay', batchId: null }, 'Lan'));
  expect(snaps[1]!.snapshot.overlay).toBeNull();
});

test('a store read that throws during a clock-sync flip is logged, not an unhandled rejection', async () => {
  const { clock, daemon, store, snaps, synced, logs } = make();
  await daemon.start();
  const orig = store.countBatches.bind(store);
  store.countBatches = () => {
    throw new Error('db locked');
  };
  synced.value = false;
  await clock.advance(60_000);
  expect(snaps).toHaveLength(0);
  expect(logs.some((l) => l.includes('db locked'))).toBe(true);
  store.countBatches = orig;
  expect(daemon.snapshot().clockSynced).toBe(false); // the flag still flipped
});

test('update_settings never leaks the SMTP password in the reply, the pushed snapshot, get_settings or the log', async () => {
  const { daemon, snaps, logs } = make({ settings: true });
  await daemon.start();
  const patch = { smtp: { host: 'h', port: 25, secure: false, user: 'u', from: 'a@b.c' }, smtpPassword: 'hunter2' };
  const r = await daemon.handle({ cmd: 'update_settings', patch }, 'Lan');
  expect(r.ok).toBe(true);
  expect(JSON.stringify(r)).not.toContain('hunter2');
  expect(snaps).toHaveLength(1);
  expect(JSON.stringify(snaps)).not.toContain('hunter2');
  expect(JSON.stringify(await daemon.handle({ cmd: 'get_settings' }, 'Lan'))).not.toContain('hunter2');
  expect(JSON.stringify(logs)).not.toContain('hunter2');
});

test('a broken config file is a BAD_REQUEST that does not echo the file, even with a password in it', async () => {
  const { daemon, configFile, logs } = make({ settings: true });
  await daemon.start();
  writeFileSync(configFile, 'smtp:\n  password: hunter2\n  host: [unclosed\n');
  const r = await daemon.handle({ cmd: 'update_settings', patch: { locale: 'en' } }, 'Lan');
  expect(!r.ok && r.code).toBe('BAD_REQUEST');
  expect(JSON.stringify(r)).not.toContain('hunter2');
  expect(JSON.stringify(logs)).not.toContain('hunter2');
});

test('if the restart flag cannot be written the settings stay applied, the snapshot is sent and the error is reported', async () => {
  const { daemon, config, dir, snaps } = make({ settings: true });
  await daemon.start();
  config.paths.dataDir = join(dir, 'missing'); // the flag file cannot be created there
  const r = await daemon.handle({ cmd: 'update_settings', patch: { locale: 'en', batch: { dryEndC: 160 } } }, 'Lan');
  expect(!r.ok && r.code).toBe('INTERNAL');
  expect(!r.ok && r.message).toMatch(/restart/);
  expect(snaps).toHaveLength(1);
  expect(snaps[0]!.snapshot.locale).toBe('en');
  expect(okValue(await daemon.handle({ cmd: 'get_settings' }, 'Lan'))).toMatchObject({ locale: 'en', batch: { dryEndC: 160 } });
});

test('a clock-sync flip broadcasts a snapshot once; an unchanged check does not', async () => {
  const { clock, daemon, snaps, synced } = make();
  await daemon.start();
  await clock.advance(60_000);
  expect(snaps).toHaveLength(0);
  synced.value = false;
  await clock.advance(60_000);
  expect(snaps.map((m) => m.snapshot.clockSynced)).toEqual([false]);
  await clock.advance(60_000);
  expect(snaps).toHaveLength(1);
  synced.value = true;
  await clock.advance(60_000);
  expect(snaps.map((m) => m.snapshot.clockSynced)).toEqual([false, true]);
});

// ---- export files -----------------------------------------------------------------

/** Polls for `ok()` for at most 2 s (real time; the daemon's export runs on real I/O, not on the fake clock). */
async function until(ok: () => boolean, what: string): Promise<void> {
  const end = Date.now() + 2000;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function startAndDrop(h: ReturnType<typeof make>): Promise<string> {
  const { batchId } = okValue(await h.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await h.clock.advance(3000);
  okValue(await h.daemon.handle({ cmd: 'drop' }, 'Lan'));
  return batchId;
}

test('an export failure does not fail the drop', async () => {
  const dir = tempDir('roastd-daemon-');
  const logsDir = join(dir, 'a-file');
  writeFileSync(logsDir, 'not a folder');
  const h = make({ dir, logsDir });
  await h.daemon.start();
  const { batchId } = okValue(await h.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await h.clock.advance(3000);
  const r = await h.daemon.handle({ cmd: 'drop' }, 'Lan');
  expect(r.ok).toBe(true);
  expect(h.store.getBatch(batchId)!.meta.status).toBe('dropped');
  await until(() => h.logs.some((l) => l.startsWith(`export ${batchId} failed: `)), 'the export warning');
});

test('drop writes the files', async () => {
  const h = make();
  await h.daemon.start();
  const id = await startAndDrop(h);
  await until(() => existsSync(join(h.config.paths.logsDir, `${id}.png`)), 'the png');
  for (const ext of ['csv', 'json', 'png']) expect(existsSync(join(h.config.paths.logsDir, `${id}.${ext}`))).toBe(true);
  expect(h.logs.filter((l) => l.includes('export'))).toEqual([]);
});

test('roasted weight rewrites the json', async () => {
  const h = make();
  await h.daemon.start();
  const id = await startAndDrop(h);
  const jsonPath = join(h.config.paths.logsDir, `${id}.json`);
  const roastedKg = () => (existsSync(jsonPath) ? (JSON.parse(readFileSync(jsonPath, 'utf8')) as { meta: { roastedKg: number | null } }).meta.roastedKg : undefined);
  await until(() => existsSync(join(h.config.paths.logsDir, `${id}.png`)), 'the first export');
  expect(roastedKg()).toBeNull();
  okValue(await h.daemon.handle({ cmd: 'set_roasted_weight', batchId: id, kg: 12.9 }, 'Lan'));
  await until(() => roastedKg() === 12.9, 'the rewritten json');
});

test('an aborted batch writes nothing', async () => {
  const h = make();
  await h.daemon.start();
  const { batchId: aborted } = okValue(await h.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await h.clock.advance(3000);
  okValue(await h.daemon.handle({ cmd: 'abort' }, 'Lan'));
  okValue(await h.daemon.handle({ cmd: 'set_roasted_weight', batchId: aborted, kg: 10 }, 'Lan'));
  // A later dropped batch proves the export queue has run: the aborted batch must still have no files.
  const dropped = await startAndDrop(h);
  await until(() => existsSync(join(h.config.paths.logsDir, `${dropped}.png`)), 'the dropped batch png');
  expect(readdirSync(h.config.paths.logsDir).filter((n) => n.startsWith(aborted))).toEqual([]);
});

test('update_batch pushes a snapshot and a state to clients and rewrites the JSON of a dropped batch', async () => {
  const h = make();
  await h.daemon.start();
  const id = await startAndDrop(h);
  const jsonPath = join(h.config.paths.logsDir, `${id}.json`);
  const meta = () => (JSON.parse(readFileSync(jsonPath, 'utf8')) as { meta: { lot: string; weightKg: number; species?: string } }).meta;
  await until(() => existsSync(join(h.config.paths.logsDir, `${id}.png`)), 'the first export');
  expect(meta()).toMatchObject({ lot: 'A', weightKg: 15 });

  h.snaps.length = 0;
  h.msgs.length = 0;
  okValue(await h.daemon.handle({ cmd: 'update_batch', batchId: id, lot: 'Lam Dong', species: 'arabica', weightKg: 12.5 }, 'Binh'));
  expect(h.snaps).toHaveLength(1);
  expect(h.snaps[0]!.snapshot.batch).toMatchObject({ id, lot: 'Lam Dong', species: 'arabica', weightKg: 12.5 });
  expect(h.msgs.filter((m) => m.type === 'state')).toHaveLength(1); // the batch on the summary changed
  expect(h.store.listEdits(id).map((e) => [e.field, e.editedBy])).toEqual([['lot', 'Binh'], ['species', 'Binh'], ['weightKg', 'Binh']]);
  await until(() => meta().lot === 'Lam Dong', 'the rewritten json');
  expect(meta()).toMatchObject({ weightKg: 12.5, species: 'arabica' });

  // An edit that changes nothing pushes nothing; an unknown batch is refused and pushes nothing.
  okValue(await h.daemon.handle({ cmd: 'update_batch', batchId: id, lot: 'Lam Dong' }, 'Binh'));
  expect((await h.daemon.handle({ cmd: 'update_batch', batchId: 'nope', lot: 'X' }, 'Binh')).ok).toBe(false);
  expect(h.snaps).toHaveLength(1);
});

test('update_batch of a dropped batch rewrites the JSON, but not the CSV or the PNG', async () => {
  const h = make();
  await h.daemon.start();
  const id = await startAndDrop(h);
  const file = (ext: string) => join(h.config.paths.logsDir, `${id}.${ext}`);
  await until(() => existsSync(file('png')), 'the first export');
  for (const ext of ['csv', 'json', 'png']) rmSync(file(ext));
  okValue(await h.daemon.handle({ cmd: 'update_batch', batchId: id, weightKg: 12.5 }, 'Binh'));
  await until(() => existsSync(file('json')), 'the rewritten json');
  expect(JSON.parse(readFileSync(file('json'), 'utf8')).meta).toMatchObject({ weightKg: 12.5 });
  expect(existsSync(file('csv'))).toBe(false);
  expect(existsSync(file('png'))).toBe(false);
  expect(h.daemon.snapshot().defaults.weightKg).toBe(12.5); // the newest batch speaks for the next Charge
});

test('update_batch of an aborted batch writes no files, and no mail is queued by an edit', async () => {
  const h = make();
  await h.daemon.start();
  const { batchId: aborted } = okValue(await h.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await h.clock.advance(3000);
  okValue(await h.daemon.handle({ cmd: 'abort' }, 'Lan'));
  okValue(await h.daemon.handle({ cmd: 'update_batch', batchId: aborted, lot: 'B' }, 'Lan'));
  const dropped = await startAndDrop(h);
  await until(() => existsSync(join(h.config.paths.logsDir, `${dropped}.png`)), 'the dropped batch png');
  expect(readdirSync(h.config.paths.logsDir).filter((n) => n.startsWith(aborted))).toEqual([]);
  expect(h.store.countQueuedEmails()).toBe(0);
});

// ---- email block of the snapshot (protocol v3) -------------------------------------------

const SMTP = { host: 'smtp.example.com', port: 465, secure: true, user: 'u', from: 'roast@example.com' };

test('snapshot().email.ready needs an smtp block and a saved password', () => {
  const { daemon, config } = make();
  expect(daemon.snapshot().email.ready).toBe(false); // no smtp block
  config.smtp = { ...SMTP };
  expect(daemon.snapshot().email.ready).toBe(false); // smtp, but no password
  config.smtp = { ...SMTP, password: 'hunter2' };
  expect(daemon.snapshot().email.ready).toBe(true);
  expect(JSON.stringify(daemon.snapshot())).not.toContain('hunter2');
});

test('snapshot().email follows the settings the file now says', async () => {
  const { daemon } = make({ settings: true });
  await daemon.start();
  expect(daemon.snapshot().email.ready).toBe(false);
  okValue(await daemon.handle({ cmd: 'update_settings', patch: { smtp: SMTP, smtpPassword: 'hunter2' } }, 'Lan'));
  expect(daemon.snapshot().email.ready).toBe(true);
  okValue(await daemon.handle({ cmd: 'update_settings', patch: { smtp: null } }, 'Lan'));
  expect(daemon.snapshot().email.ready).toBe(false);
});

test('snapshot().email.defaultTo is the last recipient, then smtp.defaultTo, then null', () => {
  const { daemon, config, store } = make();
  expect(daemon.snapshot().email.defaultTo).toBeNull();
  config.smtp = { ...SMTP, defaultTo: 'owner@example.com' };
  expect(daemon.snapshot().email.defaultTo).toBe('owner@example.com');
  store.setSetting('lastEmailTo', 'customer@example.com');
  expect(daemon.snapshot().email.defaultTo).toBe('customer@example.com');
});

test('snapshot().email.queued counts the mails still waiting to go', () => {
  const { daemon, store } = make({ roastery: true });
  store.createBatch({
    id: 'PS-20261207-01', lot: 'L', weightKg: 15, roastedKg: null, operator: 'Lan', profileId: 'test',
    chargeAt: T0, endedAt: null, status: 'dropped',
  });
  expect(daemon.snapshot().email.queued).toBe(0);
  const id = store.enqueueEmail('PS-20261207-01', 'a@b.co', T0);
  store.enqueueEmail('PS-20261207-01', 'c@d.co', T0);
  expect(daemon.snapshot().email.queued).toBe(2);
  store.updateEmail(id, { status: 'sent', sentAt: T0 });
  expect(daemon.snapshot().email.queued).toBe(1);
});

// ---- channels and warnings (protocol v4) -------------------------------------------------

const channel = (name: string, over: Partial<ModbusChannel> = {}): ModbusChannel => ({
  name,
  slave: 1,
  chart: true,
  range: [-20, 1200],
  functionCode: 3,
  value: { register: 0, type: 'int16', wordOrder: 'high-first' },
  scale: 1,
  invalidValues: [],
  ...over,
});

test('the snapshot lists the profile channels and the startup warnings', () => {
  const profile = { ...TEST_PROFILE, channels: [channel('BT'), channel('ET', { label: 'Air' }), channel('CT', { chart: false })] };
  const { daemon } = make({ profile, warnings: ['x'] });
  expect(daemon.snapshot().channels).toEqual([
    { name: 'BT', label: 'BT', chart: true },
    { name: 'ET', label: 'Air', chart: true },
    { name: 'CT', label: 'CT', chart: false },
  ]);
  expect(daemon.snapshot().warnings).toEqual(['x']);
});

test('a profile with no channels and no startup warnings gives empty lists', () => {
  const { daemon } = make();
  expect(daemon.snapshot().channels).toEqual([]);
  expect(daemon.snapshot().warnings).toEqual([]);
});

test('a roast with no bean value can be dropped and summarised', async () => {
  const h = make();
  (h.driver as ScriptedDriver).fallback = { bt: null, et: 200, extra: { CT: null } };
  await h.daemon.start();
  await h.clock.advance(3000);
  const { batchId } = okValue(await h.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await h.clock.advance(300_000);
  okValue(await h.daemon.handle({ cmd: 'drop' }, 'Lan'));

  const snap = h.daemon.snapshot();
  expect(snap.device.status).toBe('no_signal');
  expect(snap.summary).toMatchObject({ totalSec: 300, chargeBt: null, tp: null, dryEnd: null, dropBt: null });
  const b = h.store.getBatch(batchId)!;
  expect(b.events.map((e) => e.type)).toEqual(['CHARGE', 'DROP']);
  const roasted = b.samples.filter((s) => s.t > 0);
  expect(roasted).toHaveLength(300);
  expect(roasted.every((s) => s.bt === null && s.et === 200 && s.ror === null && s.extra?.['CT'] === null)).toBe(true);
  expect((h.driver as ScriptedDriver).calls.filter((c) => c.op === 'close')).toEqual([]);

  await until(() => existsSync(join(h.config.paths.logsDir, `${batchId}.png`)), 'the png');
  const csv = readFileSync(join(h.config.paths.logsDir, `${batchId}.csv`), 'utf8');
  expect(csv).toContain('\t200.0\t-1\t'); // ET, then the empty BT
  expect(h.logs.filter((l) => l.includes('export'))).toEqual([]);
});

test('a refused command says why with a reason the screen can translate', async () => {
  const { daemon } = make({ settings: true });
  await daemon.start();
  const reason = async (cmd: Parameters<typeof daemon.handle>[0]) => {
    const r = await daemon.handle(cmd, 'Lan');
    return r.ok ? 'accepted' : r.reason;
  };
  expect(await reason({ cmd: 'email', batchId: 'x', to: 'a@b.co' })).toBe('email_not_set_up');
  expect(await reason({ cmd: 'test_email', to: 'a@b.co' })).toBe('email_not_set_up');
  expect(await reason({ cmd: 'update_settings', patch: { machine: { profile: 'nope' } } })).toBe('unknown_profile');
  expect(await reason({ cmd: 'update_settings', patch: { roastery: { name: 'A', prefix: 'no good' } } })).toBe('bad_prefix');
  const smtp = { host: 'smtp.example.com', port: 465, secure: true, user: 'u', from: 'a@b.co' };
  expect(await reason({ cmd: 'update_settings', patch: { smtp } })).toBe('smtp_password_required');
  await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan');
  expect(await reason({ cmd: 'reset_settings' })).toBe('reset_while_roasting');
});

test('settings without a config file are refused as read-only', async () => {
  const { daemon } = make();
  await daemon.start();
  const r = await daemon.handle({ cmd: 'reset_settings' }, 'Lan');
  expect(!r.ok && r.reason).toBe('settings_read_only');
});

test('a failed sample write does not stop roastd: it is logged once, and the samples are written later', async () => {
  const { clock, store, daemon, logs } = make();
  await daemon.start();
  const { batchId } = okValue(await daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  const append = store.appendSamples.bind(store);
  store.appendSamples = () => {
    throw new Error('database or disk is full');
  };
  await clock.advance(16_000);
  expect(logs.filter((l) => l.includes('database or disk is full'))).toHaveLength(1);
  store.appendSamples = append;
  await clock.advance(5000);
  // every second since CHARGE, the ones from the failing 15 seconds included
  expect(store.getBatch(batchId)!.samples.filter((s) => s.t > 0 && s.t <= 19).map((s) => s.t)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
  expect(logs.some((l) => l.includes('samples are being written again'))).toBe(true);
});

test('a fault while handling a reading is logged once, not swallowed', async () => {
  const { clock, daemon, logs } = make();
  daemon.on('tick', () => {
    throw new Error('screen send broke');
  });
  await daemon.start();
  await clock.advance(5000);
  expect(logs.filter((l) => l.includes('screen send broke'))).toHaveLength(1);
});

test('a backup skipped because the clock is not synced is logged once', async () => {
  const { clock, daemon, synced, logs } = make();
  synced.value = false;
  await daemon.start();
  await clock.advance(61 * 60_000);
  expect(logs.filter((l) => l.includes('backup skipped'))).toHaveLength(1);
});

// ---- set_mark ----------------------------------------------------------------------------

test('set_mark tells every client, and rewrites the files: the chart waits while another batch roasts', async () => {
  const h = make();
  await h.daemon.start();
  const { batchId: id } = okValue(await h.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await h.clock.advance(20_000);
  okValue(await h.daemon.handle({ cmd: 'mark', event: 'FC' }, 'Lan'));
  h.snaps.length = 0;
  okValue(await h.daemon.handle({ cmd: 'set_mark', batchId: id, event: 'FC', t: null }, 'Lan'));
  expect(h.snaps).toHaveLength(1);
  expect(h.snaps[0]!.snapshot).toMatchObject({ state: 'ROASTING', dryEndC: h.config.batch.dryEndC });
  expect(h.snaps[0]!.snapshot.events.some((e) => e.type === 'FC')).toBe(false);
  okValue(await h.daemon.handle({ cmd: 'mark', event: 'FC' }, 'Lan'));
  await h.clock.advance(20_000);
  okValue(await h.daemon.handle({ cmd: 'drop' }, 'Lan'));

  const file = (ext: string) => join(h.config.paths.logsDir, `${id}.${ext}`);
  await until(() => existsSync(file('png')), 'the first export');
  const clear = () => ['csv', 'json', 'png'].forEach((ext) => rmSync(file(ext)));
  clear();
  okValue(await h.daemon.handle({ cmd: 'set_mark', batchId: id, event: 'FC', t: 25 }, 'Lan'));
  await until(() => existsSync(file('png')), 'the chart redrawn at once');
  clear();

  okValue(await h.daemon.handle({ cmd: 'start_batch', lot: 'B', weightKg: 15 }, 'Lan'));
  await h.clock.advance(3000);
  okValue(await h.daemon.handle({ cmd: 'set_mark', batchId: id, event: 'FC', t: 30 }, 'Lan'));
  await until(() => existsSync(file('json')), 'the data files');
  expect(existsSync(file('csv'))).toBe(true);
  expect(existsSync(file('png'))).toBe(false);
  okValue(await h.daemon.handle({ cmd: 'abort' }, 'Lan'));
  await until(() => existsSync(file('png')), 'the chart, once the roast ended');
});
