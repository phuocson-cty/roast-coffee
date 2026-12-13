import { describe, expect, test } from 'vitest';
import { bridgeFrame, isStale, nextDelay, PendingResults, STALE_AFTER_MS, wsUrl } from '../src/net/socket';

describe('bridgeFrame', () => {
  test('unlock carries the id and the PIN only', () => {
    expect(bridgeFrame('7', 'unlock', { pin: '4821', current: 'ignored' })).toEqual({ type: 'bridge', id: '7', op: 'unlock', pin: '4821' });
  });

  test('set_pin carries current only when given', () => {
    expect(bridgeFrame('8', 'set_pin', { pin: '4821' })).toEqual({ type: 'bridge', id: '8', op: 'set_pin', pin: '4821' });
    expect(bridgeFrame('9', 'set_pin', { pin: '4821', current: '1357' })).toEqual({ type: 'bridge', id: '9', op: 'set_pin', pin: '4821', current: '1357' });
  });

  test('lock carries no PIN', () => {
    expect(bridgeFrame('10', 'lock', { pin: 'x' })).toEqual({ type: 'bridge', id: '10', op: 'lock' });
  });
});

describe('wsUrl', () => {
  test('http gives ws on /ws without an operator', () => {
    expect(wsUrl({ protocol: 'http:', host: 'pi.local:8080' }, null)).toBe('ws://pi.local:8080/ws');
  });

  test('https gives wss', () => {
    expect(wsUrl({ protocol: 'https:', host: 'pi.local' }, null)).toBe('wss://pi.local/ws');
  });

  test('an operator is URL-encoded', () => {
    expect(wsUrl({ protocol: 'http:', host: 'pi.local:8080' }, 'An Nguyễn')).toMatch(/\?operator=An%20Nguy%E1%BB%85n$/);
  });

  test('an empty operator adds no query', () => {
    expect(wsUrl({ protocol: 'http:', host: 'h' }, '')).toBe('ws://h/ws');
  });
});

describe('nextDelay', () => {
  test('doubles from one second and caps at ten', () => {
    expect([0, 1, 2, 3, 4, 5].map(nextDelay)).toEqual([1000, 2000, 4000, 8000, 10000, 10000]);
  });
});

describe('PendingResults', () => {
  test('settle resolves the waiter with the result', async () => {
    const p = new PendingResults();
    const w = p.add('1');
    p.settle('1', { ok: true, value: 5 });
    await expect(w).resolves.toEqual({ ok: true, value: 5 });
  });

  test('failAll resolves every waiter with INTERNAL', async () => {
    const p = new PendingResults();
    const a = p.add('1');
    const b = p.add('2');
    p.failAll('x');
    const failed = { ok: false, code: 'INTERNAL', message: 'x' };
    await expect(a).resolves.toEqual(failed);
    await expect(b).resolves.toEqual(failed);
  });

  test('settle of an unknown id is a no-op', () => {
    const p = new PendingResults();
    expect(() => p.settle('nope', { ok: true, value: 1 })).not.toThrow();
  });

  test('a settled waiter is not failed again', async () => {
    const p = new PendingResults();
    const w = p.add('1');
    p.settle('1', { ok: true, value: 1 });
    p.failAll('x');
    await expect(w).resolves.toEqual({ ok: true, value: 1 });
  });
});

describe('isStale', () => {
  test('a socket is stale once no frame came for the limit', () => {
    expect(isStale(1_000, 5_999, 5_000)).toBe(false);
    expect(isStale(1_000, 6_000, 5_000)).toBe(true);
    expect(isStale(1_000, 60_000, 5_000)).toBe(true);
  });

  test('a frame just now is not stale', () => {
    expect(isStale(10_000, 10_000, 5_000)).toBe(false);
  });

  test('a clock that stepped back is not stale', () => {
    expect(isStale(10_000, 2_000, 5_000)).toBe(false);
  });

  test('the limit is 5 s: roastd ticks every second in every state', () => {
    expect(STALE_AFTER_MS).toBe(5_000);
  });
});
