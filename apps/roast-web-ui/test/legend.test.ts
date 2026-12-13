import { describe, expect, test } from 'vitest';
import type { RoastEvent } from '@roast/core';
import { legendEntries } from '../src/components/legend';

const gasAir = (payload: RoastEvent['payload']): RoastEvent => ({ type: 'GAS_AIR', t: 10, bt: 100, et: 200, source: 'cli', ...(payload ? { payload } : {}) });
const ids = (running: boolean, events: RoastEvent[]): string[] => legendEntries(running, events).map((e) => e.id);

describe('legendEntries', () => {
  test('the curves are always named', () => {
    expect(ids(false, [])).toEqual(['bt', 'et', 'ror', 'ref']);
    expect(ids(true, [])).toEqual(['bt', 'et', 'ror', 'ref']);
  });

  test('gas and air are named only when the running batch has them, each on its own', () => {
    expect(ids(true, [gasAir({ gas: 60 })])).toEqual(['bt', 'et', 'ror', 'ref', 'g']);
    expect(ids(true, [gasAir({ air: 3 })])).toEqual(['bt', 'et', 'ror', 'ref', 'a']);
    expect(ids(true, [gasAir({ gas: 60, air: 3 })])).toEqual(['bt', 'et', 'ror', 'ref', 'g', 'a']);
  });

  test('with no batch running the chart shows the idle trace, which has no gas or air', () => {
    expect(ids(false, [gasAir({ gas: 60, air: 3 })])).toEqual(['bt', 'et', 'ror', 'ref']);
  });
});
