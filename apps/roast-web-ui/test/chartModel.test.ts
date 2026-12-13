import { describe, expect, test } from 'vitest';
import type { RoastEvent, Sample } from '@roast/core';
import { buildChartModel, showsPreview, type ChartInput } from '../src/chart/chartModel';

const mk = (t: number, bt: number | null, et: number | null = null, ror: number | null = null, extra?: Record<string, number>): Sample =>
  extra ? { t, bt, et, ror, extra } : { t, bt, et, ror };

const ev = (type: RoastEvent['type'], t: number, bt: number | null, payload?: RoastEvent['payload']): RoastEvent => ({
  type,
  t,
  bt,
  et: null,
  source: 'auto',
  ...(payload ? { payload } : {}),
});

const input = (over: Partial<ChartInput> = {}): ChartInput => ({
  samples: [],
  overlay: null,
  events: [],
  nowT: null,
  width: 800,
  height: 400,
  locale: 'vi',
  extraKeys: [],
  ...over,
});

describe('buildChartModel', () => {
  test('a null BT splits the curve', () => {
    const samples = [mk(0, 20), mk(1, 21), mk(2, null), mk(3, 23), mk(4, 24)];
    const m = buildChartModel(input({ samples }));
    expect(m.bt.length).toBe(2);
    expect(m.bt[0]?.length).toBe(2);
    expect(m.bt[1]?.length).toBe(2);
    for (const seg of m.bt) for (const [px, py] of seg) {
      expect(Number.isNaN(px)).toBe(false);
      expect(Number.isNaN(py)).toBe(false);
    }
  });

  test('time and temperature map into the plot', () => {
    const m = buildChartModel(input({ samples: [mk(0, 20), mk(10, 30)] }));
    expect(m.x(m.tMin)).toBe(m.plot.left);
    expect(m.x(m.tMax)).toBe(m.plot.left + m.plot.width);
    expect(m.y(0)).toBe(m.plot.top + m.plot.height);
    expect(m.y(250)).toBe(m.plot.top);
    expect(m.plot).toEqual({ left: 34, top: 8, width: 800 - 34 - 30, height: 400 - 8 - 18 });
  });

  test('room asked for at the top (the legend lies there) is kept clear of curves and labels', () => {
    const events = [ev('CHARGE', 0, 249)];
    const m = buildChartModel(input({ samples: [mk(0, 249), mk(10, 250)], events, padTop: 40 }));
    expect(m.plot.top).toBe(40);
    expect(m.plot.height).toBe(400 - 40 - 18);
    expect(m.y(m.tempMax)).toBe(40);
    for (const label of m.markers) expect(label.ly).toBeGreaterThan(40);
    expect(buildChartModel(input({ padTop: 0 })).plot.top).toBe(8);
  });

  test('the axis grows past 250', () => {
    const m = buildChartModel(input({ samples: [mk(0, 262)] }));
    expect(m.tempMax).toBe(300);
    expect(buildChartModel(input({ samples: [mk(0, 100)] })).tempMax).toBe(250);
  });

  test('tMax is at least 12 minutes and grows', () => {
    expect(buildChartModel(input({ nowT: 100 })).tMax).toBe(720);
    expect(buildChartModel(input({ nowT: 700 })).tMax).toBe(840);
  });

  test('gas holds until the next change', () => {
    const events = [ev('GAS_AIR', 10, null, { gas: 60 }), ev('GAS_AIR', 100, null, { gas: 40 })];
    const m = buildChartModel(input({ events, nowT: 150 }));
    expect(m.gas[0]).toEqual([
      [m.x(10), m.yPct(60)],
      [m.x(100), m.yPct(60)],
      [m.x(100), m.yPct(40)],
      [m.x(150), m.yPct(40)],
    ]);
    expect(m.air).toEqual([]);
  });

  test('a marker carries a localised label', () => {
    const events = [ev('TP', 70, 99.7)];
    const m = buildChartModel(input({ events, locale: 'vi' }));
    expect(m.markers.length).toBe(1);
    expect(m.markers[0]?.type).toBe('TP');
    expect(m.markers[0]?.label).toBe('TP 99,7°');
    expect(m.markers[0]?.x).toBe(m.x(70));
    expect(m.markers[0]?.y).toBe(m.y(99.7));
  });

  test('a marker with no BT stays at ET, named without a temperature', () => {
    const events = [{ ...ev('CHARGE', 0, null), et: 210 }];
    const m = buildChartModel(input({ events, locale: 'vi' }));
    expect(m.markers).toEqual([expect.objectContaining({ type: 'CHARGE', x: m.x(0), y: m.y(210), label: 'Nạp' })]);
  });

  test('a marker with neither BT nor ET sits at the bottom of the plot', () => {
    const events = [ev('FC', 400, null), ev('DROP', 500, null)];
    const m = buildChartModel(input({ events, locale: 'en' }));
    const bottom = m.plot.top + m.plot.height;
    expect(m.markers.map((k) => [k.type, k.x, k.y])).toEqual([
      ['FC', m.x(400), bottom],
      ['DROP', m.x(500), bottom],
    ]);
    for (const k of m.markers) expect(k.label).not.toMatch(/°|—|null|NaN/);
  });

  test('projection extends the last 30 s slope 60 s', () => {
    const samples: Sample[] = [];
    for (let t = 240; t <= 300; t++) samples.push(mk(t, 190 - (300 - t) * 0.1));
    const m = buildChartModel(input({ samples }));
    expect(m.projection.bt).not.toBeNull();
    const [from, to] = m.projection.bt!;
    expect(from[0]).toBeCloseTo(m.x(300), 6);
    expect(from[1]).toBeCloseTo(m.y(190), 6);
    expect(to[0]).toBeCloseTo(m.x(360), 6);
    expect(to[1]).toBeCloseTo(m.y(196), 6);
    expect(m.projection.et).toBeNull();

    const one = buildChartModel(input({ samples: [mk(300, 190)] }));
    expect(one.projection.bt).toBeNull();
  });

  test('a finished batch has no projection line', () => {
    const samples: Sample[] = [];
    for (let t = 240; t <= 300; t++) samples.push(mk(t, 190 - (300 - t) * 0.1, 200 - (300 - t) * 0.1));
    const live = buildChartModel(input({ samples }));
    expect(live.projection.bt).not.toBeNull();
    const done = buildChartModel(input({ samples, frozen: true }));
    expect(done.projection).toEqual({ bt: null, et: null });
    expect(done.bt).toEqual(live.bt);
  });

  test('extras are drawn per key', () => {
    const samples = [mk(0, 20, null, null, { CT: 30 }), mk(1, 21, null, null, { CT: 31 }), mk(2, 22), mk(3, 23, null, null, { CT: 33 })];
    const m = buildChartModel(input({ samples, extraKeys: ['CT'] }));
    expect(m.extras.CT?.length).toBe(2);
    expect(m.extras.CT?.[0]?.length).toBe(2);
    expect(m.extras.CT?.[1]?.length).toBe(1);
  });

  test('the axis grows to hold a drawn extra hotter than BT and ET', () => {
    const samples = [mk(0, 200, 220, null, { CT: 640 })];
    const m = buildChartModel(input({ samples, extraKeys: ['CT'] }));
    expect(m.tempMax).toBe(650);
    const points = [...m.bt, ...m.et, ...(m.extras.CT ?? [])].flat();
    expect(points.length).toBe(3);
    for (const [, py] of points) {
      expect(py).toBeGreaterThanOrEqual(m.plot.top);
      expect(py).toBeLessThanOrEqual(m.plot.top + m.plot.height);
    }
    // An extra that is not drawn leaves the axis as it was.
    expect(buildChartModel(input({ samples, extraKeys: [] })).tempMax).toBe(250);
  });

  test('overlay uses its own samples', () => {
    const overlay = [mk(0, 20), mk(10, 60), mk(20, 90)];
    const m = buildChartModel(input({ samples: [mk(0, 20)], overlay }));
    expect(m.overlay.length).toBe(1);
    expect(m.overlay[0]).toEqual([
      [m.x(0), m.y(20)],
      [m.x(10), m.y(60)],
      [m.x(20), m.y(90)],
    ]);
  });
});

describe('showsPreview', () => {
  const batch = { id: 'PS-1' } as never;
  test('idle with no samples shows the live preview', () => expect(showsPreview(null, [], false)).toBe(true));
  test('a batch or samples hide it', () => {
    expect(showsPreview(batch, [], false)).toBe(false);
    expect(showsPreview(null, [mk(0, 20)], false)).toBe(false);
  });
  test('a frozen summary never shows it, even with no samples', () => expect(showsPreview(null, [], true)).toBe(false));
  test('showsPreview shows the idle trace when live is set even with a batch', () => {
    expect(showsPreview(batch, [mk(0, 20)], false, true)).toBe(true);
    expect(showsPreview(batch, [], false, true)).toBe(true);
  });
  test('showsPreview never shows it when frozen, even when live is set', () => {
    expect(showsPreview(batch, [mk(0, 20)], true, true)).toBe(false);
    expect(showsPreview(null, [], true, true)).toBe(false);
  });
});
