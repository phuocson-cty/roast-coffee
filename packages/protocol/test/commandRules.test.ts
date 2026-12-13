import { expect, test } from 'vitest';
import { BATCH_KG, LOT_MAX, NOTE_MAX, OPERATOR_MAX } from '@roast/protocol/browser';
import { parseClientMessage } from '@roast/protocol';

const accepted = (message: unknown): boolean => parseClientMessage(JSON.stringify(message)).ok;
const cmd = (command: object) => accepted({ type: 'cmd', id: '1', body: command });
const hello = (operator: string) => accepted({ type: 'hello', protocolVersion: 4, client: 'web', user: '', operator });

test('the lengths and weights a screen is told are the ones roastd applies', () => {
  expect({ BATCH_KG, LOT_MAX, NOTE_MAX, OPERATOR_MAX }).toEqual({ BATCH_KG: { min: 0.1, max: 100 }, LOT_MAX: 80, NOTE_MAX: 500, OPERATOR_MAX: 40 });
  const start = (lot: string, weightKg: number) => cmd({ cmd: 'start_batch', lot, weightKg });
  expect([start('x'.repeat(LOT_MAX), BATCH_KG.min), start('x', BATCH_KG.max)]).toEqual([true, true]);
  expect([start('x'.repeat(LOT_MAX + 1), 15), start('x', BATCH_KG.min - 0.01), start('x', BATCH_KG.max + 0.01)]).toEqual([false, false, false]);
  expect([cmd({ cmd: 'note', text: 'x'.repeat(NOTE_MAX) }), cmd({ cmd: 'note', text: 'x'.repeat(NOTE_MAX + 1) })]).toEqual([true, false]);
  expect([hello('x'.repeat(OPERATOR_MAX)), hello('x'.repeat(OPERATOR_MAX + 1))]).toEqual([true, false]);
});
