import { describe, expect, it } from 'vitest';
import { fmt } from '../src/format.js';

describe('fmt', () => {
  it('fmt examples', () => {
    expect(fmt.temp(201.44)).toBe('201.4°C');
    expect(fmt.temp(null)).toBe('—');
    expect(fmt.ror(7.42)).toBe('+7.4°C/m');
    expect(fmt.ror(-0.04)).toBe('+0.0°C/m');
    expect(fmt.ror(-3)).toBe('-3.0°C/m');
    expect(fmt.ror(null)).toBe('—');
    expect(fmt.elapsed(522)).toBe('08:42');
    expect(fmt.elapsed(null)).toBe('--:--');
    expect(fmt.dtr(14.24)).toBe('14.2%');
    expect(fmt.dtr(null)).toBe('—');
    expect(fmt.kg(12.9)).toBe('12.9 kg');
    expect(fmt.kg(null)).toBe('—');
  });

  it('elapsed pads minutes and seconds and passes 99 minutes', () => {
    expect(fmt.elapsed(0)).toBe('00:00');
    expect(fmt.elapsed(59.9)).toBe('00:59');
    expect(fmt.elapsed(3725)).toBe('62:05');
  });

  it('non-finite numbers show the placeholder', () => {
    expect(fmt.temp(Number.NaN)).toBe('—');
    expect(fmt.elapsed(Number.POSITIVE_INFINITY)).toBe('--:--');
  });
});
