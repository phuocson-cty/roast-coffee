import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@roast/core';
import type { Command } from '@roast/protocol/browser';
import { gateSend } from '../src/app/gateSend';

const mark = { cmd: 'mark', event: 'FC' } as Command;
const email = { cmd: 'email', batchId: 'b1', to: 'a@b.vn' } as Command;
const testEmail = { cmd: 'test_email', to: 'a@b.vn' } as Command;
const listBatches = { cmd: 'list_batches' } as Command;

const OK: Result<unknown> = { ok: true, value: 1 };
const PIN_REQUIRED: Result<unknown> = { ok: false, code: 'BAD_REQUEST', message: 'pin_required' };
const CANCELLED: Result<unknown> = { ok: false, code: 'BAD_REQUEST', message: 'cancelled text' };

function setup(replies: Array<Result<unknown>>, unlocks: boolean[] = [true]) {
  const send = vi.fn(async (_c: Command) => replies.shift() ?? OK);
  const ensure = vi.fn(async () => unlocks.shift() ?? true);
  return { send, ensure, gated: gateSend(send, ensure, () => 'cancelled text') };
}

describe('gateSend', () => {
  test('a mark command passes through without asking for the PIN', async () => {
    const { send, ensure, gated } = setup([OK]);
    expect(await gated(mark)).toEqual(OK);
    expect(ensure).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('list_batches never asks for the PIN', async () => {
    const { ensure, gated } = setup([OK]);
    await gated(listBatches);
    expect(ensure).not.toHaveBeenCalled();
  });

  test('an email command is forwarded once after the PIN is confirmed', async () => {
    const { send, ensure, gated } = setup([OK], [true]);
    expect(await gated(email)).toEqual(OK);
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(email);
  });

  test('a cancelled PIN gives one failed result and never sends', async () => {
    const { send, gated } = setup([OK], [false]);
    expect(await gated(email)).toEqual(CANCELLED);
    expect(send).not.toHaveBeenCalled();
  });

  test('test_email is gated like email', async () => {
    const { send, ensure, gated } = setup([OK], [false]);
    const r = await gated(testEmail);
    expect(r.ok).toBe(false);
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  test.each([
    { cmd: 'get_settings' },
    { cmd: 'list_machines' },
    { cmd: 'update_settings', patch: { locale: 'en' } },
    { cmd: 'reset_settings' },
  ] as Command[])('$cmd asks for the PIN before it is sent', async (c) => {
    const { send, ensure, gated } = setup([OK], [false]);
    expect(await gated(c)).toEqual(CANCELLED);
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  test('a pin_required reply asks again and retries once', async () => {
    const second: Result<unknown> = { ok: true, value: 'second' };
    const { send, ensure, gated } = setup([PIN_REQUIRED, second], [true, true]);
    expect(await gated(email)).toEqual(second);
    expect(ensure).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(2);
  });

  test('a second pin_required reply is returned and there is no third attempt', async () => {
    const { send, gated } = setup([PIN_REQUIRED, PIN_REQUIRED, OK], [true, true]);
    expect(await gated(email)).toEqual(PIN_REQUIRED);
    expect(send).toHaveBeenCalledTimes(2);
  });

  test('a cancel on the retry gives the cancelled result', async () => {
    const { send, gated } = setup([PIN_REQUIRED, OK], [true, false]);
    expect(await gated(email)).toEqual(CANCELLED);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('another failure is returned as it is, without a retry', async () => {
    const other: Result<unknown> = { ok: false, code: 'INVALID_STATE', message: 'email is not set up' };
    const { send, ensure, gated } = setup([other], [true]);
    expect(await gated(email)).toEqual(other);
    expect(send).toHaveBeenCalledTimes(1);
    expect(ensure).toHaveBeenCalledTimes(1);
  });

  test('the cancelled text can depend on the command that was refused', async () => {
    const send = vi.fn(async (_c: Command) => OK);
    const gated = gateSend(send, async () => false, (c) => `no pin for ${c.cmd}`);
    expect(await gated(email)).toEqual({ ok: false, code: 'BAD_REQUEST', message: 'no pin for email' });
    expect(await gated({ cmd: 'get_settings' })).toEqual({ ok: false, code: 'BAD_REQUEST', message: 'no pin for get_settings' });
    expect(send).not.toHaveBeenCalled();
  });

  test('an ensureUnlocked that throws still gives exactly one failed result', async () => {
    const send = vi.fn(async () => OK);
    const gated = gateSend(
      send,
      async () => {
        throw new Error('boom');
      },
      () => 'cancelled text',
    );
    expect(await gated(email)).toEqual({ ok: false, code: 'INTERNAL', message: 'boom' });
    expect(send).not.toHaveBeenCalled();
  });
});
