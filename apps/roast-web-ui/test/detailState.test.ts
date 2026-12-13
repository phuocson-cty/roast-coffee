import { describe, expect, test } from 'vitest';
import type { BatchData } from '@roast/protocol/browser';
import { afterSave, nextLoad, type Load } from '../src/review/detailState';
import { formatKgInput } from '../src/review/weightInput';

const data = (id: string): BatchData => ({
  meta: { id, lot: 'L', weightKg: 15, roastedKg: null, operator: 'An', profileId: 'p', chargeAt: 0, endedAt: null, status: 'dropped' },
  samples: [],
  events: [],
  summary: null,
});

describe('afterSave', () => {
  test('the list is always reloaded; the detail only when the saved batch is still the open one', () => {
    expect(afterSave('A', 'A')).toEqual({ reloadList: true, refreshDetail: true });
    expect(afterSave('A', 'B')).toEqual({ reloadList: true, refreshDetail: false });
    expect(afterSave('A', null)).toEqual({ reloadList: true, refreshDetail: false });
  });
});

describe('nextLoad', () => {
  const ready: Load = { kind: 'ready', data: data('A') };

  test('a good answer is shown', () => {
    expect(nextLoad({ kind: 'loading' }, 'A', false, { ok: true, value: data('A') })).toEqual({ kind: 'ready', data: data('A') });
    expect(nextLoad(ready, 'A', true, { ok: true, value: data('A') })).toEqual({ kind: 'ready', data: data('A') });
  });

  test('a failed silent refresh keeps the batch already on screen', () => {
    expect(nextLoad(ready, 'A', true, { ok: false, message: 'Chưa kết nối roastd' })).toBe(ready);
  });

  test('a failure with nothing on screen, or a failed full load, shows the error', () => {
    expect(nextLoad({ kind: 'loading' }, 'A', true, { ok: false, message: 'x' })).toEqual({ kind: 'error', message: 'x' });
    expect(nextLoad(ready, 'A', false, { ok: false, message: 'x' })).toEqual({ kind: 'error', message: 'x' });
  });

  test('a silent failure does not keep the data of another batch', () => {
    expect(nextLoad(ready, 'B', true, { ok: false, message: 'x' })).toEqual({ kind: 'error', message: 'x' });
  });
});

describe('formatKgInput', () => {
  test('writes the stored weight with all its decimals and the locale separator', () => {
    expect(formatKgInput('vi', 12.35)).toBe('12,35');
    expect(formatKgInput('en', 12.35)).toBe('12.35');
    expect(formatKgInput('vi', 12)).toBe('12');
    expect(formatKgInput('vi', 0.125)).toBe('0,125');
  });

  test('round-trips through parseKg unchanged', async () => {
    const { parseKg } = await import('../src/review/weightInput');
    for (const kg of [12.35, 12.4, 0.1, 99.999, 7]) expect(parseKg(formatKgInput('vi', kg))).toBe(kg);
  });

  test('no stored weight gives an empty field', () => {
    expect(formatKgInput('vi', null)).toBe('');
  });
});
