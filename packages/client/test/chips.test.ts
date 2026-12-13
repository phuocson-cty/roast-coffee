import { describe, expect, it } from 'vitest';
import type { BatchMeta, EventType, RoastEvent, SessionState } from '@roast/core';
import { chipsFor, QUIET_BT_C, type ChipId } from '../src/chips.js';

const BATCH: BatchMeta = {
  id: 'b-42',
  lot: 'Lot A',
  weightKg: 12,
  roastedKg: null,
  operator: 'An',
  profileId: 'p',
  chargeAt: 0,
  endedAt: null,
  status: 'roasting',
};

const ev = (type: EventType, t = 10): RoastEvent => ({ type, t, bt: 100, et: 200, source: 'auto' });
const NONE: ReadonlySet<ChipId> = new Set();

function chips(over: Partial<Parameters<typeof chipsFor>[0]> = {}): ChipId[] {
  return chipsFor({ state: 'ROASTING', batch: BATCH, events: [ev('CHARGE', 0), ev('TP', 90)], bt: 120, confirmed: NONE, ...over });
}

describe('chipsFor', () => {
  it('QUIET_BT_C is 185', () => {
    expect(QUIET_BT_C).toBe(185);
  });

  it('no chips before TP', () => {
    expect(chips({ events: [ev('CHARGE', 0)] })).toEqual([]);
    expect(chips({ events: [] })).toEqual([]);
  });

  it('chips after TP and before FC, material then kg', () => {
    expect(chips()).toEqual(['material', 'kg']);
  });

  it('a Dry End counts as a TP for the chips', () => {
    expect(chips({ events: [ev('CHARGE', 0), ev('DRY_END', 200)] })).toEqual(['material', 'kg']);
  });

  it('none after FC', () => {
    expect(chips({ events: [ev('CHARGE', 0), ev('TP', 90), ev('FC', 480)] })).toEqual([]);
    expect(chips({ events: [ev('CHARGE', 0), ev('FC', 480)] })).toEqual([]);
  });

  it('none at or above QUIET_BT_C', () => {
    expect(chips({ bt: QUIET_BT_C - 0.1 })).toEqual(['material', 'kg']);
    expect(chips({ bt: QUIET_BT_C })).toEqual([]);
    expect(chips({ bt: 210 })).toEqual([]);
  });

  it('none while IDLE, DEVELOPMENT or SUMMARY', () => {
    for (const state of ['IDLE', 'DEVELOPMENT', 'SUMMARY'] as SessionState[]) {
      expect(chips({ state }), state).toEqual([]);
    }
  });

  it('none without a batch', () => {
    expect(chips({ batch: null })).toEqual([]);
  });

  it('a confirmed chip is not offered again', () => {
    expect(chips({ confirmed: new Set<ChipId>(['material']) })).toEqual(['kg']);
    expect(chips({ confirmed: new Set<ChipId>(['kg']) })).toEqual(['material']);
    expect(chips({ confirmed: new Set<ChipId>(['material', 'kg']) })).toEqual([]);
  });

  it('a null bt does not hide the chips', () => {
    expect(chips({ bt: null })).toEqual(['material', 'kg']);
  });
});
