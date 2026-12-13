import { describe, expect, test } from 'vitest';
import type { BatchSummary } from '@roast/core';
import { lastBatchLine, shortBatchId, splitReading } from '../src/review/lastBatchLine';

const summary: BatchSummary = {
  batchId: 'PS-1',
  totalSec: 605,
  chargeBt: 200.2,
  tp: { t: 75, bt: 90.5 },
  dryEnd: { t: 270, bt: 150 },
  fc: { t: 480, bt: 196 },
  sc: null,
  dropBt: 210.4,
  phases: { drying: null, maillard: null, development: null },
  dtr: 20,
  weightLossPct: 16,
  gasAir: [],
  notes: [],
};

describe('lastBatchLine', () => {
  test('formats total time, FC and Drop as mm:ss with vi decimal commas', () => {
    expect(lastBatchLine(summary, 'vi')).toEqual({ total: '10:05', fc: '08:00 196,0°C', drop: '10:05 210,4°C', loss: '16,0%' });
  });

  test('en uses a decimal point', () => {
    expect(lastBatchLine(summary, 'en')).toEqual({ total: '10:05', fc: '08:00 196.0°C', drop: '10:05 210.4°C', loss: '16.0%' });
  });

  test('loss is null without a roasted weight', () => {
    expect(lastBatchLine({ ...summary, weightLossPct: null }, 'vi').loss).toBeNull();
  });

  test('a missing FC or Drop reading is a dash, never a number', () => {
    const line = lastBatchLine({ ...summary, fc: null, dropBt: null }, 'vi');
    expect(line.fc).toBe('—');
    expect(line.drop).toBe('10:05 —');
  });
});

describe('shortBatchId', () => {
  test('keeps the counter after the last dash, with a leading #', () => {
    expect(shortBatchId('PS-20261212-03')).toBe('#03');
    expect(shortBatchId('PS-20261212-117')).toBe('#117');
    expect(shortBatchId('A-B-C-7')).toBe('#7');
  });

  test('an id with no dash, or nothing after the last dash, is shown unchanged', () => {
    expect(shortBatchId('PS1')).toBe('PS1');
    expect(shortBatchId('')).toBe('');
    expect(shortBatchId('PS-')).toBe('PS-');
  });
});

describe('splitReading', () => {
  test('splits a figure into its time and its temperature', () => {
    expect(splitReading('08:00 196,0°C')).toEqual({ time: '08:00', temp: '196,0°C' });
    expect(splitReading('10:05 —')).toEqual({ time: '10:05', temp: '—' });
  });

  test('a figure with no space (the total, a missing reading, the loss) has no temperature', () => {
    expect(splitReading('10:05')).toEqual({ time: '10:05', temp: null });
    expect(splitReading('—')).toEqual({ time: '—', temp: null });
    expect(splitReading('16,0%')).toEqual({ time: '16,0%', temp: null });
  });
});
