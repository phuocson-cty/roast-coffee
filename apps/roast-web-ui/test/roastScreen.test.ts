import { describe, expect, test } from 'vitest';
import { initialView, type ViewModel } from '@roast/client';
import type { BatchMeta, RoastEvent, Sample } from '@roast/core';
import { buildChartModel, type ChartInput, type ChartModel } from '../src/chart/chartModel';
import { cardCells } from '../src/components/cards';
import { phaseBands } from '../src/components/phaseBands';

const ev = (type: RoastEvent['type'], t: number, bt: number | null = 100, payload?: RoastEvent['payload']): RoastEvent => ({
  type,
  t,
  bt,
  et: null,
  source: 'auto',
  ...(payload ? { payload } : {}),
});

/** One sample a second from 0 to `end`: BT falls to 90 at 90 s, then climbs. */
const roast = (end: number): Sample[] =>
  Array.from({ length: end + 1 }, (_, t) => ({ t, bt: t <= 90 ? 200 - t * 1.2 : 92 + (t - 90) * 0.2, et: 200, ror: t <= 90 ? -72 : 12 }));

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

const batch = { id: 'PS-1', lot: 'Cầu Đất', weightKg: 15, operator: 'A' } as BatchMeta;
const view = (over: Partial<ViewModel>): ViewModel => ({ ...initialView, locale: 'vi', ...over });

describe('before the turning point', () => {
  test('the chart draws no RoR and no forecast', () => {
    const m = buildChartModel(input({ samples: roast(60), events: [ev('CHARGE', 0, 200)] }));
    expect(m.ror).toEqual([]);
    expect(m.projection).toEqual({ bt: null, et: null });
    expect(m.bt.length).toBe(1);
  });

  test('after it, RoR and the forecast start at the turning point', () => {
    const m = buildChartModel(input({ samples: roast(300), events: [ev('CHARGE', 0, 200), ev('TP', 90, 92)] }));
    expect(m.ror[0]?.[0]?.[0]).toBeCloseTo(m.x(91), 6); // the first rate at or above 0 after the turning point
    expect(m.projection.bt).not.toBeNull();
    // Right after the turning point the slope uses no sample from the fall before it.
    const early = buildChartModel(input({ samples: roast(100), events: [ev('CHARGE', 0, 200), ev('TP', 90, 92)] }));
    expect(early.projection.bt![1][1]).toBeLessThan(early.projection.bt![0][1]);
  });

  test('the RoR curve starts where the rate climbs through 0, and keeps a later stall', () => {
    const rate = [-30, -10, 2, 8, -1, 5];
    const samples = rate.map((ror, i) => ({ t: 90 + i, bt: 92 + i, et: 200, ror }));
    const m = buildChartModel(input({ samples, events: [ev('CHARGE', 0, 200), ev('TP', 90, 92)] }));
    expect(m.ror[0]?.map(([px]) => px)).toEqual([92, 93, 94, 95].map((t) => m.x(t)));
  });

  test('a first crack with no turning point ever recorded brings RoR and the forecast back', () => {
    const events = [ev('CHARGE', 0, 200), ev('FC', 200, 114)];
    const m = buildChartModel(input({ samples: roast(300), events }));
    expect(m.ror[0]?.[0]?.[0]).toBeCloseTo(m.x(200), 6);
    expect(m.projection.bt).not.toBeNull();
    const live = { at: 0, t: 300, bt: 134, et: 200, ror: 12 };
    expect(cardCells(view({ batch, events, live, nowT: 300 })).find((c) => c.id === 'rorBt')?.value).toBe('+12,0');
  });

  test('the idle preview, with no charge, keeps its RoR', () => {
    expect(buildChartModel(input({ samples: roast(60) })).ror.length).toBe(1);
  });

  test('the RoR card is a dash during a batch until the turning point', () => {
    const live = { at: 0, t: 30, bt: 140, et: 200, ror: -145.5 };
    const ror = (over: Partial<ViewModel>) => cardCells(view({ live, nowT: 30, ...over })).find((c) => c.id === 'rorBt')?.value;
    expect(ror({ batch, events: [ev('CHARGE', 0)] })).toBe('—');
    expect(ror({ batch, events: [ev('CHARGE', 0), ev('TP', 20)] })).toBe('-145,5');
    expect(ror({ batch: null })).toBe('-145,5');
  });
});

describe('RoR scale', () => {
  test('0 sits at the top of the gas/air band and 25 at the top of the plot', () => {
    const m = buildChartModel(input({}));
    expect(m.yRor(0)).toBeCloseTo(m.yPct(100), 6);
    expect(m.yRor(25)).toBeCloseTo(m.plot.top, 6);
    expect(m.ticksRor).toEqual([0, 5, 10, 15, 20, 25]);
    expect(m.plot.width).toBe(800 - 34 - 30);
  });

  test('a faster roast stretches the scale, but not past 40', () => {
    const at = (ror: number) =>
      buildChartModel(input({ samples: [{ t: 100, bt: 150, et: 200, ror }], events: [ev('CHARGE', 0), ev('TP', 90)] })).ticksRor.at(-1);
    expect(at(31)).toBe(35);
    expect(at(90)).toBe(40);
  });
});

describe('gas and air labels', () => {
  test('each change is labelled, and a change right after another replaces its label', () => {
    const events = [
      ev('GAS_AIR', 0, null, { gas: 60, air: 3 }),
      ev('GAS_AIR', 300, null, { gas: 45 }),
      ev('GAS_AIR', 305, null, { gas: 40 }),
    ];
    const m = buildChartModel(input({ events, nowT: 600 }));
    expect(m.stepLabels.filter((l) => l.key === 'gas').map((l) => l.text)).toEqual(['Gas 60', 'Gas 40']);
    expect(m.stepLabels.filter((l) => l.key === 'air').map((l) => l.text)).toEqual(['Gió 3']);
  });
});

type Box = { x1: number; x2: number; y1: number; y2: number };
const boxes = (m: ChartModel): Box[] => m.markers.map((k) => ({ x1: k.lx, x2: k.lx + k.width, y1: k.ly - 15, y2: k.ly }));
const overlap = (a: Box, b: Box): boolean => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

describe('event labels', () => {
  test('first crack and drop close together do not overlap, and stay inside the plot', () => {
    const events = [ev('FC', 269, 139.8), ev('DROP', 285, 144.5), ev('SC', 280, 142)];
    const m = buildChartModel(input({ events, measure: (s) => s.length * 8 }));
    const all = boxes(m);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) expect(overlap(all[i]!, all[j]!)).toBe(false);
      expect(all[i]!.x1).toBeGreaterThanOrEqual(m.plot.left);
      expect(all[i]!.x2).toBeLessThanOrEqual(m.plot.left + m.plot.width);
      expect(all[i]!.y1).toBeGreaterThanOrEqual(m.plot.top);
    }
  });

  test('a label at the right edge turns to the left of its point', () => {
    const m = buildChartModel(input({ events: [ev('DROP', 719, 205)], measure: () => 70 }));
    expect(m.markers[0]!.lx + 70).toBeLessThanOrEqual(m.markers[0]!.x);
  });
});

describe('phaseBands', () => {
  const events = [ev('CHARGE', 0), ev('DRY_END', 300), ev('FC', 560)];

  test('each band says its time and share, and the running one is marked', () => {
    const bands = phaseBands(view({ batch, events, nowT: 600, dtr: 6.7 }));
    expect(bands.map((b) => b.text)).toEqual(['Sấy 05:00 · 50%', 'Maillard 04:20 · 43%', 'Phát triển 00:40 · 6,7%']);
    expect(bands.map((b) => b.current)).toEqual([false, false, true]);
  });

  test('idle has no bands', () => {
    expect(phaseBands(view({ batch: null }))).toEqual([]);
  });
});
