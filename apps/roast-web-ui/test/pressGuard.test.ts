import { describe, expect, test } from 'vitest';
import { initialFlow, type FlowState } from '@roast/client';
import { PRESS_GUARD_MS, shouldIgnorePress } from '../src/app/pressGuard';

const flow = (over: Partial<FlowState> = {}): FlowState => ({ ...initialFlow(), ...over });

describe('shouldIgnorePress', () => {
  test('a press is ignored while a command is in flight', () => {
    expect(shouldIgnorePress(flow({ inFlight: true, defaultChangedAt: 0 }), 10_000)).toBe(true);
  });

  test('a press 100 ms after the default pill changed is ignored', () => {
    expect(shouldIgnorePress(flow({ defaultChangedAt: 5_000 }), 5_100)).toBe(true);
  });

  test('a press 500 ms after the default changed and not in flight is allowed', () => {
    expect(shouldIgnorePress(flow({ defaultChangedAt: 5_000 }), 5_500)).toBe(false);
  });

  test('the guard window is the same 400 ms as the default guard of the flow', () => {
    expect(PRESS_GUARD_MS).toBe(400);
    expect(shouldIgnorePress(flow({ defaultChangedAt: 0 }), 399)).toBe(true);
    expect(shouldIgnorePress(flow({ defaultChangedAt: 0 }), 400)).toBe(false);
  });

  test('a fresh flow allows a press', () => {
    expect(shouldIgnorePress(initialFlow(), 0)).toBe(false);
  });

  test('the confirming press of an armed Drop is not blocked by this helper', () => {
    const armed = flow({ mode: 'confirm', armed: { pill: 'drop', at: 4_900, batchId: 'b1' }, inFlight: true, defaultChangedAt: 4_950 });
    expect(shouldIgnorePress(armed, 5_000)).toBe(false);
  });
});
