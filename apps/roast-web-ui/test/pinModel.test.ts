import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@roast/core';
import { attemptPin, NO_PIN, pinErrorKey, pinFromData, type BridgeOpFn } from '../src/app/pinModel';

const bridge = (r: Result<unknown>) => vi.fn<BridgeOpFn>(async () => r);
const okData: Result<unknown> = { ok: true, value: { pinSet: true, unlocked: true } };
const fail = (message: string): Result<unknown> => ({ ok: false, code: 'BAD_REQUEST', message });

describe('pinFromData', () => {
  test('reads the bridge answer', () => {
    expect(pinFromData({ pinSet: true, unlocked: false })).toEqual({ set: true, unlocked: false });
  });
  test('anything else is null', () => {
    expect(pinFromData(null)).toBeNull();
    expect(pinFromData({ pinSet: 'yes' })).toBeNull();
    expect(pinFromData(undefined)).toBeNull();
  });
  test('NO_PIN is locked and not set', () => {
    expect(NO_PIN).toEqual({ set: false, unlocked: false });
  });
});

describe('pinErrorKey', () => {
  test('maps the bridge reasons', () => {
    expect(pinErrorKey('wrong_pin')).toBe('web.pin.wrong');
    expect(pinErrorKey('locked_out')).toBe('web.pin.lockedOut');
    expect(pinErrorKey('invalid_pin')).toBe('web.pin.invalid');
  });
  test('an unknown reason gets the generic failure text', () => {
    expect(pinErrorKey('pin_store_failed')).toBe('web.pin.failed');
    expect(pinErrorKey('Chưa kết nối roastd')).toBe('web.pin.failed');
  });
});

describe('attemptPin', () => {
  test('create with a matching confirm sets the PIN and unlocks', async () => {
    const op = bridge(okData);
    expect(await attemptPin('create', '4821', '4821', op)).toEqual({ kind: 'unlocked' });
    expect(op).toHaveBeenCalledWith('set_pin', { pin: '4821' });
  });

  test('create with a mismatched confirm is refused without a call', async () => {
    const op = bridge(okData);
    expect(await attemptPin('create', '4821', '4822', op)).toEqual({ kind: 'retry', mode: 'create', error: 'web.pin.mismatch' });
    expect(op).not.toHaveBeenCalled();
  });

  test('a PIN that is not 4 to 8 digits is refused without a call', async () => {
    const op = bridge(okData);
    for (const bad of ['', '123', '123456789', '12a4', '12 34']) {
      expect(await attemptPin('enter', bad, undefined, op)).toEqual({ kind: 'retry', mode: 'enter', error: 'web.pin.invalid' });
    }
    expect(op).not.toHaveBeenCalled();
  });

  test('enter unlocks with the typed PIN', async () => {
    const op = bridge(okData);
    expect(await attemptPin('enter', '48210000', undefined, op)).toEqual({ kind: 'unlocked' });
    expect(op).toHaveBeenCalledWith('unlock', { pin: '48210000' });
  });

  test('a wrong PIN stays in enter mode with the wrong text', async () => {
    expect(await attemptPin('enter', '4821', undefined, bridge(fail('wrong_pin')))).toEqual({ kind: 'retry', mode: 'enter', error: 'web.pin.wrong' });
  });

  test('a lock-out shows the lock-out text', async () => {
    expect(await attemptPin('enter', '4821', undefined, bridge(fail('locked_out')))).toEqual({ kind: 'retry', mode: 'enter', error: 'web.pin.lockedOut' });
  });

  test('already_set while creating switches to enter mode without an error', async () => {
    expect(await attemptPin('create', '4821', '4821', bridge(fail('already_set')))).toEqual({ kind: 'retry', mode: 'enter', error: null });
  });

  test('a dropped connection shows the generic failure and keeps the mode', async () => {
    const dropped: Result<unknown> = { ok: false, code: 'INTERNAL', message: 'Chưa kết nối roastd' };
    expect(await attemptPin('create', '4821', '4821', bridge(dropped))).toEqual({ kind: 'retry', mode: 'create', error: 'web.pin.failed' });
  });

  test('a call that throws is a generic failure, not an exception', async () => {
    const op = vi.fn<BridgeOpFn>(async () => {
      throw new Error('x');
    });
    expect(await attemptPin('enter', '4821', undefined, op)).toEqual({ kind: 'retry', mode: 'enter', error: 'web.pin.failed' });
  });
});

describe('attemptPin change', () => {
  test('sends set_pin with the new PIN and the current one', async () => {
    const op = bridge(okData);
    expect(await attemptPin('change', '5555', '5555', op, '4821')).toEqual({ kind: 'unlocked' });
    expect(op).toHaveBeenCalledTimes(1);
    expect(op).toHaveBeenCalledWith('set_pin', { pin: '5555', current: '4821' });
  });

  test('a new PIN that differs from the confirm is refused without a call', async () => {
    const op = bridge(okData);
    expect(await attemptPin('change', '5555', '5556', op, '4821')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.mismatch' });
    expect(await attemptPin('change', '5555', undefined, op, '4821')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.mismatch' });
    expect(op).not.toHaveBeenCalled();
  });

  test('a new PIN that is not 4 to 8 digits is refused without a call', async () => {
    const op = bridge(okData);
    for (const bad of ['', '123', '123456789', '12a4', '12 34']) {
      expect(await attemptPin('change', bad, bad, op, '4821')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.invalid' });
    }
    expect(op).not.toHaveBeenCalled();
  });

  test('the current PIN is required and must look like a PIN, else no call', async () => {
    const op = bridge(okData);
    for (const bad of [undefined, '', '12', '12a4', '123456789']) {
      expect(await attemptPin('change', '5555', '5555', op, bad)).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.invalid' });
    }
    expect(op).not.toHaveBeenCalled();
  });

  test('a wrong current PIN stays in change mode with the wrong text', async () => {
    expect(await attemptPin('change', '5555', '5555', bridge(fail('wrong_pin')), '0000')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.wrong' });
  });

  test('a lock-out shows the lock-out text and keeps change mode', async () => {
    expect(await attemptPin('change', '5555', '5555', bridge(fail('locked_out')), '0000')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.lockedOut' });
  });

  test('the bridge saying invalid_pin shows the invalid text', async () => {
    expect(await attemptPin('change', '5555', '5555', bridge(fail('invalid_pin')), '4821')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.invalid' });
  });

  test('a dropped connection or a throwing call is the generic failure in change mode', async () => {
    const dropped: Result<unknown> = { ok: false, code: 'INTERNAL', message: 'Chưa kết nối roastd' };
    expect(await attemptPin('change', '5555', '5555', bridge(dropped), '4821')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.failed' });
    const op = vi.fn<BridgeOpFn>(async () => {
      throw new Error('x');
    });
    expect(await attemptPin('change', '5555', '5555', op, '4821')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.failed' });
  });

  test('already_set is not special in change mode', async () => {
    expect(await attemptPin('change', '5555', '5555', bridge(fail('already_set')), '4821')).toEqual({ kind: 'retry', mode: 'change', error: 'web.pin.failed' });
  });

  test('the other modes never send a current PIN', async () => {
    const op = bridge(okData);
    await attemptPin('create', '4821', '4821', op, 'ignored');
    await attemptPin('enter', '4821', undefined, op, 'ignored');
    expect(op).toHaveBeenNthCalledWith(1, 'set_pin', { pin: '4821' });
    expect(op).toHaveBeenNthCalledWith(2, 'unlock', { pin: '4821' });
  });
});
