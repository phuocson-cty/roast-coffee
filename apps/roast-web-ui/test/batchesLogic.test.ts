import { describe, expect, test } from 'vitest';
import type { BatchMeta } from '@roast/core';
import { detailActions } from '../src/review/detailActions';
import { dayLabel } from '../src/review/dayLabel';
import { parseKg } from '../src/review/weightInput';

const meta = (status: BatchMeta['status']): BatchMeta => ({
  id: 'PS-20261210-01', lot: 'L', weightKg: 15, roastedKg: null, operator: 'An', profileId: 'p', chargeAt: 0, endedAt: null, status,
});

describe('detailActions', () => {
  test('a dropped batch offers everything; the e-mail form needs a set-up mailbox', () => {
    expect(detailActions(meta('dropped'), true)).toEqual({ weight: true, export: true, reference: true, email: 'form' });
    expect(detailActions(meta('dropped'), false)).toEqual({ weight: true, export: true, reference: true, email: 'hint' });
  });

  test('an aborted batch has weight and exports but no e-mail', () => {
    expect(detailActions(meta('aborted'), true)).toEqual({ weight: true, export: true, reference: true, email: 'none' });
    expect(detailActions(meta('aborted'), false).email).toBe('none');
  });

  test('a roasting batch offers nothing: it is the live batch, so it is not a reference for itself either', () => {
    expect(detailActions(meta('roasting'), true)).toEqual({ weight: false, export: false, reference: false, email: 'none' });
    expect(detailActions(meta('roasting'), false)).toEqual({ weight: false, export: false, reference: false, email: 'none' });
  });
});

describe('dayLabel', () => {
  test('writes DD/MM/YYYY from a YYYY-MM-DD day', () => {
    expect(dayLabel('2026-12-09')).toBe('09/12/2026');
    expect(dayLabel('2027-01-02')).toBe('02/01/2027');
  });

  test('leaves anything that is not a day as it is', () => {
    expect(dayLabel('today')).toBe('today');
  });
});

describe('parseKg', () => {
  test('takes a decimal comma or point inside 0.1 to 100', () => {
    expect(parseKg('12,4')).toBe(12.4);
    expect(parseKg(' 12.4 ')).toBe(12.4);
    expect(parseKg('0.1')).toBe(0.1);
    expect(parseKg('100')).toBe(100);
  });

  test('refuses empty, text and out of range', () => {
    expect(parseKg('')).toBeNull();
    expect(parseKg('abc')).toBeNull();
    expect(parseKg('0')).toBeNull();
    expect(parseKg('0,09')).toBeNull();
    expect(parseKg('100,1')).toBeNull();
    expect(parseKg('-5')).toBeNull();
  });
});
