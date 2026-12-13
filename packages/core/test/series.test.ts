import { expect, test } from 'vitest';
import { readingRuns } from '@roast/core';

const samples = (values: Array<number | null | undefined>) => values.map((v, t) => ({ t, v }));
const runs = (values: Array<number | null | undefined>) => readingRuns(samples(values), (s) => s.v).map((run) => run.map((p) => [p.t, p.v]));

test('a missing reading ends the run, so a chart shows a gap and not a line across it', () => {
  expect(runs([1, 2, null, 4, undefined, 6, 7])).toEqual([[[0, 1], [1, 2]], [[3, 4]], [[5, 6], [6, 7]]]);
});

test('NaN, Infinity and a reading without a time are missing readings too', () => {
  expect(runs([1, Number.NaN, 3, Number.POSITIVE_INFINITY, 5])).toEqual([[[0, 1]], [[2, 3]], [[4, 5]]]);
  expect(readingRuns([{ t: 0, v: 1 }, { t: Number.NaN, v: 2 }, { t: 2, v: 3 }], (s) => s.v)).toHaveLength(2);
});

test('no readings, no runs', () => {
  expect(runs([])).toEqual([]);
  expect(runs([null, null])).toEqual([]);
});
