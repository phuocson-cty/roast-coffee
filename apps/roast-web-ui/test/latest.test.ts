import { describe, expect, test } from 'vitest';
import { createLatest } from '../src/review/latest';

describe('createLatest', () => {
  test('tokens increase', () => {
    const latest = createLatest();
    const a = latest.next();
    const b = latest.next();
    const c = latest.next();
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  test('the newest token is current', () => {
    const latest = createLatest();
    const token = latest.next();
    expect(latest.isCurrent(token)).toBe(true);
  });

  test('an older token is not current after next is called again', () => {
    const latest = createLatest();
    const first = latest.next();
    const second = latest.next();
    expect(latest.isCurrent(first)).toBe(false);
    expect(latest.isCurrent(second)).toBe(true);
  });

  test('a token never issued is not current', () => {
    const latest = createLatest();
    expect(latest.isCurrent(1)).toBe(false);
    latest.next();
    expect(latest.isCurrent(99)).toBe(false);
  });

  test('two counters are independent', () => {
    const one = createLatest();
    const two = createLatest();
    const a = one.next();
    two.next();
    two.next();
    expect(one.isCurrent(a)).toBe(true);
  });
});
