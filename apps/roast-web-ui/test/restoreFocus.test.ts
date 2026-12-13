import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { restoreFocus, type Focusable } from '../src/app/restoreFocus';

function el(over: Partial<{ isConnected: boolean; inert: boolean }> = {}) {
  const state = { isConnected: true, inert: false, ...over };
  const focus = vi.fn();
  const node: Focusable = {
    get isConnected() {
      return state.isConnected;
    },
    closest: () => (state.inert ? {} : null),
    focus,
  };
  return { node, focus, state };
}

describe('restoreFocus', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('does nothing for null', () => {
    expect(() => restoreFocus(null)).not.toThrow();
  });

  test('focuses a free element on the next timer', () => {
    const { node, focus } = el();
    restoreFocus(node);
    expect(focus).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  test('waits while the element is inert and focuses once it is free', () => {
    const { node, focus, state } = el({ inert: true });
    restoreFocus(node);
    vi.advanceTimersByTime(50);
    expect(focus).not.toHaveBeenCalled();
    state.inert = false;
    vi.advanceTimersByTime(20);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  test('gives up trying to wait after a few frames and still focuses once', () => {
    const { node, focus } = el({ inert: true });
    restoreFocus(node);
    vi.advanceTimersByTime(1000);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  test('does not focus an element that left the page', () => {
    const { node, focus, state } = el();
    restoreFocus(node);
    state.isConnected = false;
    vi.advanceTimersByTime(1000);
    expect(focus).not.toHaveBeenCalled();
  });
});
