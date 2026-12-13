import { expect, test } from 'vitest';
import type { RoastEvent, Sample } from '@roast/core';
import type { BatchData } from '@roast/protocol';
import { mailChartSvg } from '../src/mail/chart.js';

const batch = (bt: Array<number | null>, events: RoastEvent[] = []): BatchData => ({
  meta: {
    id: 'PS-20261208-01', lot: 'Cau Dat', weightKg: 15, roastedKg: null, operator: 'Lan', profileId: 'simulator',
    chargeAt: 0, endedAt: null, status: 'dropped',
  },
  samples: bt.map((v, t): Sample => ({ t, bt: v, et: null, ror: null })),
  events,
  summary: null,
});

const lines = (svg: string): string[] => svg.match(/<polyline[^>]*>/g) ?? [];

test('a missing bean reading breaks the line instead of being drawn across', () => {
  expect(lines(mailChartSvg(batch([100, 101, 102, null, null, 150, 151]), 'en')!)).toHaveLength(2);
});

test('first crack without dry end shades the time before it as drying, up to first crack', () => {
  const mark = (type: RoastEvent['type'], t: number): RoastEvent => ({ type, t, bt: 100 + t, et: null, source: 'manual' });
  const svg = mailChartSvg(batch([100, 101, 102, 103, 104], [mark('CHARGE', 0), mark('FC', 2)]), 'en')!;
  // The plot is 80..1016 wide for 60 s, so first crack at 2 s ends the band 31.2 px in.
  expect(svg).toContain('<rect x="80.0" y="56" width="31.2" height="388" fill="#c8962e"');
  expect(svg).not.toContain('#b0602a');
});

test('dry end without first crack shades the time after it as Maillard, up to the end', () => {
  const mark = (type: RoastEvent['type'], t: number): RoastEvent => ({ type, t, bt: 100 + t, et: null, source: 'manual' });
  const svg = mailChartSvg(batch([100, 101, 102, 103, 104], [mark('CHARGE', 0), mark('DRY_END', 2)]), 'en')!;
  expect(svg).toContain('<rect x="111.2" y="56" width="904.8" height="388" fill="#b0602a"');
});

test('a whole curve is one line', () => {
  expect(lines(mailChartSvg(batch([100, 101, 102, 103]), 'en')!)).toHaveLength(1);
});
