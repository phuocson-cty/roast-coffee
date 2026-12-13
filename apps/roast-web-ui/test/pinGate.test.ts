import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@roast/core';
import type { Command } from '@roast/protocol/browser';
import { gateSend } from '../src/app/gateSend';
import { createPinGate, type PinAsk } from '../src/app/pinGate';
import { NO_PIN, type BridgeOpFn, type PinState } from '../src/app/pinModel';

const OK_BRIDGE: Result<unknown> = { ok: true, value: { pinSet: true, unlocked: true } };

/** A stand-in for the hook: the PIN state is a plain object changed synchronously, as the hook's ref is. */
function setup(initial: PinState, opts: { connected?: boolean; bridge?: BridgeOpFn } = {}) {
  const store = { pin: { ...initial }, connected: opts.connected ?? true };
  const shown: Array<PinAsk | null> = [];
  const bridgeOp: BridgeOpFn = opts.bridge ?? (async () => OK_BRIDGE);
  const gate = createPinGate({
    getPin: () => store.pin,
    isConnected: () => store.connected,
    bridgeOp,
    show: (a) => shown.push(a),
  });
  return { store, shown, gate };
}

describe('createPinGate', () => {
  test('already unlocked resolves true without a dialog', async () => {
    const { gate, shown } = setup({ set: true, unlocked: true });
    expect(await gate.ensureUnlocked()).toBe(true);
    expect(shown).toEqual([]);
  });

  test('offline resolves false at once without a dialog', async () => {
    const { gate, shown } = setup({ set: true, unlocked: false }, { connected: false });
    expect(await gate.ensureUnlocked()).toBe(false);
    expect(shown).toEqual([]);
  });

  test('opens create mode when no PIN is set and enter mode when one is', () => {
    const a = setup(NO_PIN);
    void a.gate.ensureUnlocked();
    expect(a.shown[0]?.mode).toBe('create');
    const b = setup({ set: true, unlocked: false });
    void b.gate.ensureUnlocked();
    expect(b.shown[0]?.mode).toBe('enter');
  });

  test('two concurrent calls share one dialog and one answer', async () => {
    const { gate, shown } = setup({ set: true, unlocked: false });
    const p1 = gate.ensureUnlocked();
    const p2 = gate.ensureUnlocked();
    expect(shown.filter((s) => s !== null)).toHaveLength(1);
    expect(p1).toBe(p2);
    await gate.submit('4821');
    expect(await p1).toBe(true);
  });

  test('a second ask right after the unlock needs no dialog (settings then machines)', async () => {
    const { gate, shown, store } = setup({ set: true, unlocked: false }, {
      bridge: async () => {
        store.pin = { set: true, unlocked: true };
        return OK_BRIDGE;
      },
    });
    const first = gate.ensureUnlocked();
    await gate.submit('4821');
    expect(await first).toBe(true);
    expect(await gate.ensureUnlocked()).toBe(true);
    expect(shown.filter((s) => s !== null && !s.busy)).toHaveLength(1);
  });

  test('an ask made while the answer is awaited joins the open dialog', async () => {
    const { gate, shown } = setup({ set: true, unlocked: false });
    const first = gate.ensureUnlocked();
    const submitting = gate.submit('4821');
    const joined = gate.ensureUnlocked();
    expect(joined).toBe(first);
    await submitting;
    expect(await joined).toBe(true);
    expect(shown.filter((s) => s !== null && s.attempt === 0 && !s.busy)).toHaveLength(1);
  });

  test('cancel resolves false and hides the dialog', async () => {
    const { gate, shown } = setup({ set: true, unlocked: false });
    const p = gate.ensureUnlocked();
    gate.cancel();
    expect(await p).toBe(false);
    expect(shown.at(-1)).toBeNull();
  });

  test('a disconnect resolves false and hides the dialog', async () => {
    const { gate, shown } = setup({ set: true, unlocked: false });
    const p = gate.ensureUnlocked();
    gate.disconnected();
    expect(await p).toBe(false);
    expect(shown.at(-1)).toBeNull();
  });

  test('a submit answered after the dialog closed is ignored', async () => {
    let answer: (r: Result<unknown>) => void = () => {};
    const bridge: BridgeOpFn = () => new Promise((resolve) => (answer = resolve));
    const { gate, shown } = setup({ set: true, unlocked: false }, { bridge });
    const p = gate.ensureUnlocked();
    const submitted = gate.submit('4821');
    gate.cancel();
    const shownBefore = shown.length;
    answer(OK_BRIDGE);
    await submitted;
    expect(await p).toBe(false);
    expect(shown).toHaveLength(shownBefore); // nothing re-opened or updated
  });

  test('a refusal keeps the dialog, bumps the attempt and shows the error', async () => {
    const bridge: BridgeOpFn = async () => ({ ok: false, code: 'BAD_REQUEST', message: 'wrong_pin' });
    const { gate, shown } = setup({ set: true, unlocked: false }, { bridge });
    void gate.ensureUnlocked();
    await gate.submit('4821');
    expect(shown.at(-1)).toEqual({ mode: 'enter', error: 'web.pin.wrong', busy: false, attempt: 1 });
  });

  test('a second submit while one is in flight is ignored', async () => {
    const bridge = vi.fn<BridgeOpFn>(() => new Promise(() => {}));
    const { gate } = setup({ set: true, unlocked: false }, { bridge });
    void gate.ensureUnlocked();
    void gate.submit('4821');
    await gate.submit('4821');
    expect(bridge).toHaveBeenCalledTimes(1);
  });
});

describe('gateSend with the PIN gate (the pin_required retry)', () => {
  test('the retry sees the lock flipped by the reply and asks for the PIN again', async () => {
    const store = { pin: { set: true, unlocked: true } as PinState };
    const seenAtAsk: boolean[] = [];
    const shown: Array<PinAsk | null> = [];
    const gate = createPinGate({
      getPin: () => store.pin,
      isConnected: () => true,
      bridgeOp: async () => {
        store.pin = { set: true, unlocked: true };
        return OK_BRIDGE;
      },
      show: (a) => {
        shown.push(a);
        if (a) seenAtAsk.push(store.pin.unlocked);
      },
    });
    const replies: Array<Result<unknown>> = [
      { ok: false, code: 'BAD_REQUEST', message: 'pin_required' },
      { ok: true, value: 'sent' },
    ];
    const send = vi.fn(async (_c: Command) => {
      const r = replies.shift() as Result<unknown>;
      // The hook clears the flag synchronously, before it settles the waiter.
      if (!r.ok && r.message === 'pin_required') store.pin = { ...store.pin, unlocked: false };
      return r;
    });
    const gated = gateSend(send, gate.ensureUnlocked, () => 'cancelled');
    const result = gated({ cmd: 'email', batchId: 'b', to: 'a@b.vn' } as Command);
    await vi.waitFor(() => expect(shown.filter((s) => s !== null)).toHaveLength(1)); // the dialog opened for the retry
    expect(seenAtAsk).toEqual([false]);
    await gate.submit('4821');
    expect(await result).toEqual({ ok: true, value: 'sent' });
    expect(send).toHaveBeenCalledTimes(2);
  });
});
