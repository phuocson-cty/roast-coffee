import { expect, test } from 'vitest';
import type { BatchData } from '@roast/protocol';
import type { RoastEvent, Sample } from '@roast/core';
import { chartSvg } from '../src/chart.js';
import { renderPng } from '../src/png.js';
import { escapeHtml } from '../src/escape.js';

const OPTS = { width: 1600, height: 900, title: 'PS-20261208-01 / Cau Dat / 08.12.2026' };

const ev = (type: RoastEvent['type'], t: number): RoastEvent => ({ type, t, bt: 100, et: 130, source: 'auto' });

const fixture = (): BatchData => {
  const samples: Sample[] = [];
  for (let t = -2; t <= 600; t++) {
    samples.push({ t, bt: 100 + t / 10, et: 150 + t / 10, ror: t < 30 ? null : 10 + (t % 7) });
  }
  return {
    meta: {
      id: 'PS-20261208-01', lot: 'Cau Dat', weightKg: 15, roastedKg: 12.5, operator: 'Lan', profileId: 'simulator',
      chargeAt: Date.parse('2026-12-08T01:00:05Z'), endedAt: null, status: 'dropped',
    },
    samples,
    events: [ev('CHARGE', 0), ev('TP', 90), ev('DRY_END', 270), ev('FC', 480), ev('SC', 560), ev('DROP', 600)],
    summary: null,
  };
};

const polylines = (svg: string): string[] => svg.match(/<polyline[^>]*>/g) ?? [];

test('svg has the three series', () => {
  const lines = polylines(chartSvg(fixture(), OPTS));
  expect(lines).toHaveLength(3);
  expect(lines.filter((l) => l.includes('#d62728'))).toHaveLength(1);
  expect(lines.filter((l) => l.includes('#1f77b4'))).toHaveLength(1);
  expect(lines.filter((l) => l.includes('#2ca02c'))).toHaveLength(1);
});

test('svg labels each event', () => {
  const svg = chartSvg(fixture(), OPTS);
  for (const label of ['TP', 'DE', 'FC', 'SC', 'DROP']) expect(svg).toContain(`>${label}<`);
  expect(svg).not.toContain('>CHARGE<');
});

test('title is escaped', () => {
  const svg = chartSvg(fixture(), { ...OPTS, title: 'PS-1 A<b>&' });
  expect(svg).toContain('A&lt;b&gt;&amp;');
  expect(svg).not.toContain('A<b>');
});

test('escapeHtml replaces the five characters', () => {
  expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
});

test('null readings break the line', () => {
  const b = fixture();
  b.samples.find((s) => s.t === 100)!.bt = null;
  const lines = polylines(chartSvg(b, OPTS));
  expect(lines.filter((l) => l.includes('#d62728'))).toHaveLength(2);
  expect(lines.filter((l) => l.includes('#1f77b4'))).toHaveLength(1);
});

test('samples before charge are not drawn', () => {
  const b = fixture();
  const first = polylines(chartSvg(b, OPTS)).find((l) => l.includes('#d62728'))!;
  const pts = /points="([^"]*)"/.exec(first)![1]!.trim().split(/\s+/);
  expect(pts).toHaveLength(601); // t = 0..600
});

test('a batch with no samples still renders', () => {
  const b = fixture();
  b.samples = [];
  b.events = [];
  const svg = chartSvg(b, OPTS);
  expect(polylines(svg)).toHaveLength(0);
  expect(renderPng(svg).length).toBeGreaterThan(0);
});

test('png is 1600x900', () => {
  const png = renderPng(chartSvg(fixture(), OPTS));
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(png.readUInt32BE(16)).toBe(1600);
  expect(png.readUInt32BE(20)).toBe(900);
});

test('non-finite values do not reach the svg', () => {
  const b = fixture();
  b.samples.find((x) => x.t === 100)!.bt = NaN;
  b.samples.find((x) => x.t === 200)!.et = Infinity;
  b.events.push(ev('FC', Infinity));
  const svg = chartSvg(b, OPTS);
  expect(svg).not.toContain('NaN');
  expect(svg).not.toContain('Infinity');
  expect(renderPng(svg).length).toBeGreaterThan(0);
});

test('a control character in the title still renders', () => {
  const svg = chartSvg(fixture(), { ...OPTS, title: 'PS-1 A\x01B\x0BC' });
  expect(svg).toContain('PS-1 ABC');
  expect(renderPng(svg).length).toBeGreaterThan(0);
});

/** Every y coordinate of every polyline. */
const ys = (svg: string): number[] =>
  polylines(svg).flatMap((l) =>
    /points="([^"]*)"/.exec(l)![1]!.trim().split(/\s+/).map((p) => Number(p.split(',')[1])),
  );

test('out-of-range readings stay inside the plot', () => {
  const b = fixture();
  b.samples.find((x) => x.t === 100)!.bt = -999;
  b.samples.find((x) => x.t === 101)!.et = 9999;
  b.samples.find((x) => x.t === 200)!.ror = 99;
  b.samples.find((x) => x.t === 201)!.ror = -99;
  const all = ys(chartSvg(b, OPTS));
  expect(all.length).toBeGreaterThan(0);
  // plot area: top 90, bottom 900 - 80
  for (const y of all) {
    expect(y).toBeGreaterThanOrEqual(90);
    expect(y).toBeLessThanOrEqual(820);
  }
});

test.each([1e9, 1e20])('an absurd reading of %s keeps the y axis capped', (huge) => {
  const b = fixture();
  b.samples.find((x) => x.t === 100)!.bt = huge;
  b.samples.find((x) => x.t === 101)!.et = huge;
  const started = Date.now();
  const svg = chartSvg(b, OPTS);
  expect(Date.now() - started).toBeLessThan(2000);
  expect(svg.match(/stroke="#e0e0e0"/g) ?? []).toHaveLength(11); // 0..500 every 50
  const all = ys(svg);
  expect(all.length).toBeGreaterThan(0);
  for (const y of all) {
    expect(y).toBeGreaterThanOrEqual(90);
    expect(y).toBeLessThanOrEqual(820);
  }
});
