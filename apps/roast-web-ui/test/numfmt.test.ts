import { describe, expect, test } from 'vitest';
import { formatNumber, formatSigned, localizeDecimals } from '../src/numfmt';

describe('formatNumber', () => {
  test('uses a decimal comma for vi', () => expect(formatNumber('vi', 193.94, 1)).toBe('193,9'));
  test('uses a decimal point for en', () => expect(formatNumber('en', 193.94, 1)).toBe('193.9'));
  test('shows a dash for null', () => expect(formatNumber('vi', null, 1)).toBe('—'));
  test('shows a dash for NaN', () => expect(formatNumber('en', NaN, 1)).toBe('—'));
  test('shows a dash for Infinity', () => expect(formatNumber('en', Infinity, 1)).toBe('—'));
});

describe('formatSigned', () => {
  test('plus sign for a positive value, comma in vi', () => expect(formatSigned('vi', 9.6, 1)).toBe('+9,6'));
  test('a value that rounds to zero shows +0.0', () => expect(formatSigned('en', -0.04, 1)).toBe('+0.0'));
  test('minus sign for a negative value', () => expect(formatSigned('en', -2.5, 1)).toBe('-2.5'));
  test('shows a dash for null', () => expect(formatSigned('en', null, 1)).toBe('—'));
});

describe('localizeDecimals', () => {
  test('vi: a decimal comma before a unit', () => expect(localizeDecimals('vi', '[00:05] Charge lúc 200.2°C')).toBe('[00:05] Charge lúc 200,2°C'));
  test('vi: ids, addresses and times are untouched', () => {
    expect(localizeDecimals('vi', 'Sent PS-20261210-03 to a.b@x.vn')).toBe('Sent PS-20261210-03 to a.b@x.vn');
    expect(localizeDecimals('vi', '[01:02.5] Ghi chú v1.2.3 xong.')).toBe('[01:02.5] Ghi chú v1.2.3 xong.');
  });
  test('vi: kg and percent', () => expect(localizeDecimals('vi', 'Nạp 15.0 kg, 58.0%')).toBe('Nạp 15,0 kg, 58,0%'));
  test('vi: a bare degree sign', () => expect(localizeDecimals('vi', 'TP 99.7°')).toBe('TP 99,7°'));
  test('en is unchanged', () => expect(localizeDecimals('en', 'Nạp 15.0 kg, 58.0%')).toBe('Nạp 15.0 kg, 58.0%'));
});

test('the separator follows the language and thousands are never grouped', () => {
  expect(formatNumber('vi', 1234.5, 1)).toBe('1234,5');
  expect(formatNumber('en', 1234.5, 1)).toBe('1234.5');
});
