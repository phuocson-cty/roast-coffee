import { describe, expect, test } from 'vitest';
import { createOpenings } from '../src/settings/openings';

describe('createOpenings', () => {
  test('nothing can be submitted before an opening', () => {
    expect(createOpenings().begin()).toBeNull();
  });

  test('one submit at a time per opening', () => {
    const o = createOpenings();
    o.open();
    const t = o.begin();
    expect(t).not.toBeNull();
    expect(o.begin()).toBeNull();
    o.end(t as number);
    expect(o.begin()).not.toBeNull();
  });

  test('an answer is current only for its own opening', () => {
    const o = createOpenings();
    o.open();
    const first = o.begin() as number;
    expect(o.current(first)).toBe(true);
    o.close();
    expect(o.current(first)).toBe(false);
    o.open();
    expect(o.current(first)).toBe(false);
  });

  test('a new opening starts free even while an old submit is still in flight', () => {
    const o = createOpenings();
    o.open();
    const old = o.begin() as number;
    o.close();
    o.open();
    const next = o.begin();
    expect(next).not.toBeNull();
    // the stale submit finishing must not free the newer one
    o.end(old);
    expect(o.begin()).toBeNull();
    o.end(next as number);
    expect(o.begin()).not.toBeNull();
  });

  test('closing stops further submits', () => {
    const o = createOpenings();
    o.open();
    o.close();
    expect(o.begin()).toBeNull();
  });
});
