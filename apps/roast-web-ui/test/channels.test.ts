import { describe, expect, test } from 'vitest';
import { chartKeys, extraCards } from '../src/chart/channels';

const CH = [
  { name: 'BT', label: 'BT', chart: true },
  { name: 'ET', label: 'ET', chart: true },
  { name: 'CT', label: 'CT', chart: false },
];

describe('extraCards', () => {
  test('a listed channel keeps its card when empty or missing', () => {
    expect(extraCards(CH, undefined)).toEqual([{ key: 'CT', label: 'CT', value: null }]);
    expect(extraCards(CH, { CT: null })).toEqual([{ key: 'CT', label: 'CT', value: null }]);
  });

  test('an unlisted reading key still gets a card', () => {
    expect(extraCards([], { CT: 71 })).toEqual([{ key: 'CT', label: 'CT', value: 71 }]);
  });

  test('listed channels come first in profile order, with their label, then the unlisted keys', () => {
    const channels = [...CH, { name: 'IT', label: 'Inlet', chart: true }];
    expect(extraCards(channels, { XT: 5, IT: 180, CT: 71 })).toEqual([
      { key: 'CT', label: 'CT', value: 71 },
      { key: 'IT', label: 'Inlet', value: 180 },
      { key: 'XT', label: 'XT', value: 5 },
    ]);
  });
});

describe('chartKeys', () => {
  test('chart false is not drawn', () => {
    expect(chartKeys(CH, ['CT'])).toEqual([]);
    expect(chartKeys([], ['CT'])).toEqual(['CT']);
    expect(chartKeys(CH, ['CT', 'XT'])).toEqual(['XT']);
  });
});
