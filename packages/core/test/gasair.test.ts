import { expect, test } from 'vitest';
import { parseDecimal, parseGasAir } from '@roast/core';

const cases: Array<[string, ReturnType<typeof parseGasAir>]> = [
  ['60% / air 3', { gas: 60, air: 3, text: '60% / air 3' }],
  ['g60 a3', { gas: 60, air: 3, text: 'g60 a3' }],
  ['gas 60 air 3', { gas: 60, air: 3, text: 'gas 60 air 3' }],
  ['60 3', { gas: 60, air: 3, text: '60 3' }],
  ['60', { gas: 60, text: '60' }],
  ['a4', { air: 4, text: 'a4' }],
  ['gió 4', { air: 4, text: 'gió 4' }],
  ['2,5', { gas: 2.5, text: '2,5' }],
  ['  g60  ', { gas: 60, text: 'g60' }],
  ['a3 60', { air: 3, gas: 60, text: 'a3 60' }],
  ['abc', null],
  ['150', null],
  ['', null],
  ['60 3 5', null],
  ['60 3 x', null],
  ['g60 a101', null],
  ['g', null],
];

test.each(cases)('parseGasAir %j', (input, expected) => {
  expect(parseGasAir(input)).toEqual(expected);
});

test('parseDecimal', () => {
  expect(parseDecimal('12,9')).toBe(12.9);
  expect(parseDecimal('12.9')).toBe(12.9);
  expect(parseDecimal('')).toBeNull();
  expect(parseDecimal('x')).toBeNull();
});
