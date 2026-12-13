import { describe, expect, test } from 'vitest';
import type { Result } from '@roast/core';
import type { Command } from '@roast/protocol/browser';
import { nothingToSave, saveWeight } from '../src/review/weightInput';

function fakeSend(result: Result<unknown> | Error) {
  const sent: Command[] = [];
  const send = async (c: Command): Promise<Result<unknown>> => {
    sent.push(c);
    if (result instanceof Error) throw result;
    return result;
  };
  return { sent, send };
}

describe('saveWeight (the strip and the batch detail send the roasted weight with it)', () => {
  test('sends set_roasted_weight for the batch, with a decimal comma parsed', async () => {
    const { sent, send } = fakeSend({ ok: true, value: null });
    expect(await saveWeight(send, 'PS-1', '12,6', 'bad')).toEqual({ ok: true });
    expect(sent).toEqual([{ cmd: 'set_roasted_weight', batchId: 'PS-1', kg: 12.6 }]);
  });

  test('a refusal comes back as its message', async () => {
    const { sent, send } = fakeSend({ ok: false, code: 'INTERNAL', message: 'no such batch' });
    expect(await saveWeight(send, 'PS-1', '12.6', 'bad')).toEqual({ ok: false, error: 'no such batch' });
    expect(sent).toHaveLength(1);
  });

  test('a throwing send comes back as its message, never as an exception', async () => {
    const { send } = fakeSend(new Error('socket closed'));
    expect(await saveWeight(send, 'PS-1', '12.6', 'bad')).toEqual({ ok: false, error: 'socket closed' });
  });

  test('a weight that does not parse sends nothing and returns the invalid text', async () => {
    for (const text of ['', 'abc', '0', '101']) {
      const { sent, send } = fakeSend({ ok: true, value: null });
      expect(await saveWeight(send, 'PS-1', text, 'bad'), text).toEqual({ ok: false, error: 'bad' });
      expect(sent, text).toEqual([]);
    }
  });
});

describe('saveWeight with what the field already holds saved', () => {
  test('an unchanged weight is not sent, however it is typed; the save counts as done', async () => {
    for (const [text, saved] of [['12,9', '12,9'], ['12.90', '12,9'], [' 12,9 ', '12,9']] as const) {
      const { sent, send } = fakeSend({ ok: true, value: null });
      expect(await saveWeight(send, 'PS-1', text, 'bad', saved), text).toEqual({ ok: true });
      expect(sent, text).toEqual([]);
    }
  });

  test('an empty field asks for a number, also when nothing was ever saved', async () => {
    for (const text of ['', '  ']) {
      const { sent, send } = fakeSend({ ok: true, value: null });
      expect(await saveWeight(send, 'PS-1', text, 'bad', ''), text).toEqual({ ok: false, error: 'bad' });
      expect(sent, text).toEqual([]);
      expect(nothingToSave(text, ''), text).toBe(false);
    }
    expect(nothingToSave('12,9', '12,9')).toBe(true);
  });

  test('a changed weight is sent, and a changed but unfit one is still refused', async () => {
    const { sent, send } = fakeSend({ ok: true, value: null });
    expect(await saveWeight(send, 'PS-1', '13', 'bad', '12,9')).toEqual({ ok: true });
    expect(sent).toEqual([{ cmd: 'set_roasted_weight', batchId: 'PS-1', kg: 13 }]);
    expect(await saveWeight(send, 'PS-1', '', 'bad', '12,9')).toEqual({ ok: false, error: 'bad' });
    expect(sent).toHaveLength(1);
  });
});
