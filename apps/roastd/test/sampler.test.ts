import { expect, test } from 'vitest';
import type { Reading } from '@roast/core';
import type { DeviceStatus } from '@roast/protocol';
import { Sampler } from '../src/sampler.js';
import { FakeClock, ScriptedDriver, TEST_PROFILE } from './helpers.js';

function setup() {
  const clock = new FakeClock(0);
  const driver = new ScriptedDriver(clock);
  const got: Array<{ r: Reading; at: number; device: DeviceStatus }> = [];
  const sampler = new Sampler(driver, TEST_PROFILE, '/dev/test', clock, (r, at, device) =>
    got.push({ r, at, device: { ...device } }),
  );
  return { clock, driver, got, sampler };
}

test('emits one reading per second with status ok', async () => {
  const { clock, got, sampler } = setup();
  await sampler.start();
  await clock.advance(3000);
  expect(got.map((g) => g.at)).toEqual([1000, 2000, 3000]);
  expect(got.every((g) => g.device.status === 'ok')).toBe(true);
  expect(got[2]!.r).toEqual({ bt: 100, et: 130 });
  expect(sampler.device).toEqual({ status: 'ok', driver: 'scripted', profile: 'test', port: '/dev/test', lastReadingAt: 3000 });
});

test('a timer that fires just before its grid point does not read that second twice', async () => {
  // Node drops the fraction of a delay, so a tick can come up to 1 ms early: one extra sample moved the rest of the batch 1 s on.
  class EarlyClock extends FakeClock {
    override setTimeout(fn: () => void, ms: number): unknown {
      return super.setTimeout(fn, ms > 1 ? ms - 1 : ms);
    }
  }
  const clock = new EarlyClock(0);
  const at: number[] = [];
  const sampler = new Sampler(new ScriptedDriver(clock), TEST_PROFILE, '/dev/test', clock, (_r, t) => at.push(t));
  await sampler.start();
  await clock.advance(5000);
  expect(at).toEqual([1000, 2000, 3000, 4000, 5000]);
});

test('hung read times out and still ticks at 1 Hz', async () => {
  const { clock, driver, got, sampler } = setup();
  // the first read answers 1.5 s late: it times out at 1.8 s and is still pending at the 2 s tick (no second read
  // then), and has settled by the 3 s tick. A read that never settles is covered by the 'no new read' test below.
  const fast = driver.read.bind(driver);
  let slowLeft = 1;
  driver.read = () => {
    if (slowLeft-- <= 0) return fast();
    driver.calls.push({ op: 'read', at: clock.now() });
    return new Promise<Reading>((resolve) => clock.setTimeout(() => resolve({ bt: 1, et: 2 }), 1500));
  };
  await sampler.start();
  await clock.advance(3000);
  expect(got.map((g) => g.at)).toEqual([1000, 2000, 3000]);
  expect(got.map((g) => g.device.status)).toEqual(['no_signal', 'no_signal', 'ok']);
  expect(got[0]!.r).toEqual({ bt: null, et: null });
  expect(driver.calls.filter((c) => c.op === 'read').map((c) => c.at)).toEqual([1000, 3000]);
});

test('reopens with backoff after 3 failures', async () => {
  const { clock, driver, got, sampler } = setup();
  await sampler.start(); // open #1 at t=0
  driver.reads = ['throw', 'throw', 'throw'];
  driver.opens = ['throw', 'throw', 'ok'];
  await clock.advance(12_000);
  const opens = driver.calls.filter((c) => c.op === 'open').map((c) => c.at);
  const closes = driver.calls.filter((c) => c.op === 'close').map((c) => c.at);
  expect(closes).toEqual([3000]);
  expect(opens).toEqual([0, 4000, 6000, 11_000]);
  expect(got.map((g) => g.device.status)).toEqual([
    'no_signal', 'no_signal', 'disconnected', // 1s..3s: failures, closed at 3s
    'disconnected', 'disconnected', 'disconnected', 'disconnected', 'disconnected', 'disconnected', 'disconnected', 'disconnected', // 4s..11s
    'ok', // 12s
  ]);
  expect(got).toHaveLength(12);
});

test('open failure at start does not throw', async () => {
  const { clock, driver, got, sampler } = setup();
  driver.opens = ['throw'];
  await expect(sampler.start()).resolves.toBeUndefined();
  await clock.advance(2000);
  // the retry opens at 1 s (backoff[0]); readings flow from the next tick
  expect(got.map((g) => g.device.status)).toEqual(['disconnected', 'ok']);
  expect(driver.calls.filter((c) => c.op === 'open').map((c) => c.at)).toEqual([0, 1000]);
});

test('stop() cancels the schedule and closes the driver', async () => {
  const { clock, driver, got, sampler } = setup();
  await sampler.start();
  await clock.advance(1000);
  await sampler.stop();
  await clock.advance(5000);
  expect(got).toHaveLength(1);
  expect(driver.calls.at(-1)!.op).toBe('close');
  expect(clock.pending()).toBe(0);
});

test('onReading throwing does not count as a driver failure', async () => {
  const clock = new FakeClock(0);
  const driver = new ScriptedDriver(clock);
  let calls = 0;
  const sampler = new Sampler(driver, TEST_PROFILE, '/dev/test', clock, () => {
    calls++;
    throw new Error('callback boom');
  });
  await sampler.start();
  await clock.advance(5000);
  expect(driver.calls.filter((c) => c.op === 'close')).toEqual([]);
  expect(calls).toBe(5);
  expect(driver.calls.filter((c) => c.op === 'read')).toHaveLength(5);
  expect(clock.pending()).toBe(1); // still scheduled
  await sampler.stop();
});

/** ScriptedDriver whose opens can also hang; a hung open can be resolved later by hand. */
class OpenScriptDriver extends ScriptedDriver {
  openSteps: Array<'ok' | 'throw' | 'hang'> = [];
  releaseHungOpens: Array<() => void> = [];
  constructor(private readonly clk: FakeClock) {
    super(clk);
  }
  override open(): Promise<void> {
    this.calls.push({ op: 'open', at: this.clk.now() });
    const step = this.openSteps.shift() ?? 'ok';
    if (step === 'throw') return Promise.reject(new Error('open failed'));
    if (step === 'hang') return new Promise<void>((resolve) => this.releaseHungOpens.push(resolve));
    return Promise.resolve();
  }
}

function setupOpenScript() {
  const clock = new FakeClock(0);
  const driver = new OpenScriptDriver(clock);
  const got: Array<{ r: Reading; at: number; device: DeviceStatus }> = [];
  const sampler = new Sampler(driver, TEST_PROFILE, '/dev/test', clock, (r, at, device) =>
    got.push({ r, at, device: { ...device } }),
  );
  return { clock, driver, got, sampler };
}

test('a hanging open at start does not block start()', async () => {
  const { clock, driver, got, sampler } = setupOpenScript();
  driver.openSteps = ['hang', 'ok'];
  let started = false;
  const p = sampler.start().then(() => {
    started = true;
  });
  await clock.advance(2999);
  expect(started).toBe(false);
  await clock.advance(1); // openTimeoutMs (3000) of fake time
  await p;
  expect(started).toBe(true);
  expect(sampler.device.status).toBe('disconnected');
  await clock.advance(2000);
  // timed out at 3 s, so the retry opens after backoff[0] = 1 s, at the 4 s tick; ok from the 5 s tick
  expect(driver.calls.filter((c) => c.op === 'open').map((c) => c.at)).toEqual([0, 4000]);
  expect(got.map((g) => g.device.status)).toEqual(['disconnected', 'ok']);
  await sampler.stop();
});

test('a hanging background open is retried', async () => {
  const { clock, driver, got, sampler } = setupOpenScript();
  await sampler.start(); // open #1 ok at t=0
  driver.reads = ['throw', 'throw', 'throw'];
  driver.openSteps = ['hang', 'ok'];
  await clock.advance(10_000);
  // closed at 3 s; open #2 (hangs) at 4 s, times out at 7 s (backoff 2 s) -> open #3 at the 9 s tick
  expect(driver.calls.filter((c) => c.op === 'open').map((c) => c.at)).toEqual([0, 4000, 9000]);
  expect(got).toHaveLength(10);
  expect(got.at(-1)!.device.status).toBe('ok');
  await sampler.stop();
});

test('a timed-out open that resolves late is closed again', async () => {
  const { clock, driver, got, sampler } = setupOpenScript();
  driver.openSteps = ['hang'];
  const p = sampler.start();
  await clock.advance(3000);
  await p;
  expect(driver.calls.filter((c) => c.op === 'close')).toEqual([]);
  driver.releaseHungOpens[0]!(); // the abandoned open finally succeeds
  await clock.advance(0);
  expect(driver.calls.filter((c) => c.op === 'close').map((c) => c.at)).toEqual([3000]);
  expect(sampler.device.status).toBe('disconnected');
  expect(got).toHaveLength(0);
  await sampler.stop();
});

test('no new read while a timed-out read is still pending', async () => {
  const { clock, driver, got, sampler } = setup();
  driver.fallback = 'hang'; // every read hangs forever
  await sampler.start();
  await clock.advance(4000);
  // one read at 1 s; the 2 s and 3 s ticks find it still pending and do not read again
  expect(driver.calls.filter((c) => c.op === 'read').map((c) => c.at)).toEqual([1000]);
  expect(got.map((g) => g.at)).toEqual([1000, 2000, 3000, 4000]);
  expect(got.map((g) => g.device.status)).toEqual(['no_signal', 'no_signal', 'disconnected', 'disconnected']);
  expect(driver.calls.filter((c) => c.op === 'close').map((c) => c.at)).toEqual([3000]);
  expect(driver.calls.filter((c) => c.op === 'open').map((c) => c.at)).toEqual([0, 4000]);
  await sampler.stop();
});

test('a stale open that resolves after a newer open succeeded does not close the live connection', async () => {
  const { clock, driver, got, sampler } = setupOpenScript();
  driver.openSteps = ['hang', 'ok'];
  const starting = sampler.start();
  await clock.advance(3000); // open #1 times out
  await starting;
  await clock.advance(1500); // retry at 4000 succeeds
  driver.releaseHungOpens.shift()!(); // the stale open #1 resolves now
  await clock.advance(2000);
  expect(driver.calls.filter((c) => c.op === 'close')).toHaveLength(0);
  expect(got.at(-1)!.device.status).toBe('ok');
});

test('an empty bean value is no_signal and never reopens the port', async () => {
  const { clock, driver, got, sampler } = setup();
  driver.fallback = { bt: null, et: 130, extra: { CT: 40 } };
  await sampler.start();
  await clock.advance(5000);
  expect(got).toHaveLength(5);
  expect(got.every((g) => g.device.status === 'no_signal' && g.r.et === 130)).toBe(true);
  expect(got[4]!.r).toEqual({ bt: null, et: 130, extra: { CT: 40 } }); // the other channels are passed on untouched
  expect(sampler.device.lastReadingAt).toBeNull();
  expect(driver.calls.filter((c) => c.op === 'close')).toEqual([]);
  await sampler.stop();
});

test('an empty bean read is not a failed read: it resets the failure count', async () => {
  const { clock, driver, got, sampler } = setup();
  driver.reads = [{ bt: 100, et: 130 }, 'throw', 'throw', { bt: null, et: 131 }, 'throw', 'throw'];
  await sampler.start();
  await clock.advance(6000);
  expect(driver.calls.filter((c) => c.op === 'close')).toEqual([]);
  expect(got.map((g) => g.device.status)).toEqual(['ok', 'no_signal', 'no_signal', 'no_signal', 'no_signal', 'no_signal']);
  expect(got[3]!.r).toEqual({ bt: null, et: 131 });
  expect(sampler.device.lastReadingAt).toBe(1000); // the last time there was a bean value
  await sampler.stop();
});

test('a clock stepped back does not hold up the next attempt to open the port', async () => {
  const clock = new FakeClock(10_000_000);
  const driver = new ScriptedDriver(clock);
  driver.reads = ['throw', 'throw', 'throw'];
  driver.opens = ['ok', 'throw'];
  const sampler = new Sampler(driver, TEST_PROFILE, 'sim', clock, () => {});
  await sampler.start();
  await clock.advance(4500); // three failed reads, then a reopen that fails and waits for the next one
  expect(sampler.device.status).toBe('disconnected');
  clock.current -= 3_600_000;
  await clock.advance(20_000);
  expect(sampler.device.status).toBe('ok');
  await sampler.stop();
});
