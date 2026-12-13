import { describe, expect, test } from 'vitest';
import type { Result } from '@roast/core';
import type { Command } from '@roast/protocol/browser';
import { draftOf, planEdit, saveBatchFields, type BatchFieldsValue } from '../src/review/batchEdit';

const current: BatchFieldsValue = { species: 'robusta', lot: 'Cau Dat', weightKg: 15 };
const text = { lotRequired: 'need a detail', invalidNumber: 'need a number', failed: (r: { message: string }) => `daemon: ${r.message}` };

function fakeSend(result: Result<unknown> | Error) {
  const sent: Command[] = [];
  const send = async (c: Command): Promise<Result<unknown>> => {
    sent.push(c);
    if (result instanceof Error) throw result;
    return result;
  };
  return { sent, send };
}

describe('draftOf', () => {
  test('shows the weight with every decimal and the locale separator', () => {
    expect(draftOf('vi', { ...current, weightKg: 12.45 })).toEqual({ species: 'robusta', lot: 'Cau Dat', weight: '12,45' });
    expect(draftOf('en', { ...current, weightKg: 12.45 }).weight).toBe('12.45');
  });
});

describe('planEdit', () => {
  const draft = draftOf('vi', current);

  test('an untouched draft changes nothing', () => {
    expect(planEdit('PS-1', draft, current)).toEqual({ kind: 'unchanged' });
  });

  test('sends only the fields that changed', () => {
    expect(planEdit('PS-1', { ...draft, lot: ' Lam Dong ' }, current)).toEqual({ kind: 'update', cmd: { cmd: 'update_batch', batchId: 'PS-1', lot: 'Lam Dong' } });
    expect(planEdit('PS-1', { ...draft, species: 'arabica' }, current)).toEqual({ kind: 'update', cmd: { cmd: 'update_batch', batchId: 'PS-1', species: 'arabica' } });
    expect(planEdit('PS-1', { ...draft, weight: '12,5' }, current)).toEqual({ kind: 'update', cmd: { cmd: 'update_batch', batchId: 'PS-1', weightKg: 12.5 } });
    expect(planEdit('PS-1', { species: null, lot: 'X', weight: '12.5' }, current)).toEqual({
      kind: 'update',
      cmd: { cmd: 'update_batch', batchId: 'PS-1', lot: 'X', species: null, weightKg: 12.5 },
    });
  });

  test('a species set where there was none, and a weight typed as the same number, are told apart', () => {
    const none: BatchFieldsValue = { species: null, lot: 'A', weightKg: 15 };
    expect(planEdit('PS-1', { species: 'liberica', lot: 'A', weight: '15' }, none)).toMatchObject({ kind: 'update', cmd: { species: 'liberica' } });
    expect(planEdit('PS-1', { species: null, lot: 'A', weight: '15,0' }, none)).toEqual({ kind: 'unchanged' });
  });

  test('a blank detail is rejected, and so is a weight that is not a number or is out of range', () => {
    expect(planEdit('PS-1', { ...draft, lot: '   ' }, current)).toEqual({ kind: 'invalid', field: 'lot' });
    for (const weight of ['', 'abc', '0', '0,05', '100,1', '1,2,3']) {
      expect(planEdit('PS-1', { ...draft, weight }, current), weight).toEqual({ kind: 'invalid', field: 'weight' });
    }
  });
});

describe('saveBatchFields', () => {
  const draft = draftOf('en', current);

  test('nothing changed sends nothing and says so', async () => {
    const { sent, send } = fakeSend({ ok: true, value: null });
    expect(await saveBatchFields(send, 'PS-1', draft, current, text)).toEqual({ ok: true, changed: false });
    expect(sent).toEqual([]);
  });

  test('sends update_batch with the changed fields only', async () => {
    const { sent, send } = fakeSend({ ok: true, value: null });
    expect(await saveBatchFields(send, 'PS-1', { ...draft, weight: '14,2' }, current, text)).toEqual({ ok: true, changed: true });
    expect(sent).toEqual([{ cmd: 'update_batch', batchId: 'PS-1', weightKg: 14.2 }]);
  });

  test('a blank detail or a bad weight sends nothing and gives the local message', async () => {
    const { sent, send } = fakeSend({ ok: true, value: null });
    expect(await saveBatchFields(send, 'PS-1', { ...draft, lot: '' }, current, text)).toEqual({ ok: false, error: 'need a detail' });
    expect(await saveBatchFields(send, 'PS-1', { ...draft, weight: 'x' }, current, text)).toEqual({ ok: false, error: 'need a number' });
    expect(sent).toEqual([]);
  });

  test('a refusal comes back through the words the caller gives for it', async () => {
    const { send } = fakeSend({ ok: false, code: 'NOT_FOUND', message: 'no batch PS-1' });
    expect(await saveBatchFields(send, 'PS-1', { ...draft, lot: 'X' }, current, text)).toEqual({ ok: false, error: 'daemon: no batch PS-1' });
  });

  test('a throwing send comes back as its message, never as an exception', async () => {
    const { send } = fakeSend(new Error('socket closed'));
    expect(await saveBatchFields(send, 'PS-1', { ...draft, lot: 'X' }, current, text)).toEqual({ ok: false, error: 'socket closed' });
  });
});

describe('a form left open while another device changes the batch', () => {
  const opened: BatchFieldsValue = { species: 'arabica', lot: 'x', weightKg: 15 };
  // What the batch says by the time of Save: another device changed the species.
  const now: BatchFieldsValue = { ...opened, species: 'robusta' };

  test('the patch is measured from what the form opened with, so an edit of the lot sends the lot only', () => {
    const draft = { ...draftOf('vi', opened), lot: 'y' };
    expect(planEdit('PS-1', draft, opened)).toEqual({ kind: 'update', cmd: { cmd: 'update_batch', batchId: 'PS-1', lot: 'y' } });
    // Measured from the batch now it would put the other device's species back.
    expect(planEdit('PS-1', draft, now)).toMatchObject({ cmd: { species: 'arabica' } });
  });

  test('a form the user did not touch sends nothing', async () => {
    const { sent, send } = fakeSend({ ok: true, value: null });
    expect(await saveBatchFields(send, 'PS-1', draftOf('vi', opened), opened, text)).toEqual({ ok: true, changed: false });
    expect(sent).toEqual([]);
  });
});
