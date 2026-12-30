import { readingRuns, type BatchMeta, type EventType, type MarkType, type RoastEvent, type Sample } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import { formatNumber } from '../numfmt';
import { turnedAt } from './turned';

export type Pt = [number, number];
export type Segments = Pt[][];

export interface ChartInput {
  samples: Sample[];
  overlay: Sample[] | null;
  events: RoastEvent[];
  /** Seconds since CHARGE of the live clock; null for a finished batch. */
  nowT: number | null;
  /** CSS pixels. */
  width: number;
  height: number;
  locale: Locale;
  extraKeys: string[];
  /** A finished batch: no projection line past the last sample. */
  frozen?: boolean;
  /** Width in CSS pixels of an event label as it will be painted. */
  measure?: (text: string) => number;
  /** The mark being corrected: drawn larger. */
  activeMark?: MarkType | null;
  /** Room to keep clear above the plot, for a legend laid over the top of the chart. */
  padTop?: number;
}

export interface ChartModel {
  plot: { left: number; top: number; width: number; height: number };
  tMax: number;
  tMin: number;
  tempMax: number;
  x(t: number): number;
  y(temp: number): number;
  /** Gas/air lane: 0 is the plot bottom, 100 is 30 % of the plot height above it. */
  yPct(p: number): number;
  /** RoR in degrees a minute: 0 is the top of the gas/air band, the last of `ticksRor` the top of the plot. */
  yRor(v: number): number;
  ticksRor: number[];
  ticksT: number[];
  ticksTemp: number[];
  bt: Segments;
  et: Segments;
  ror: Segments;
  overlay: Segments;
  gas: Segments;
  air: Segments;
  extras: Record<string, Segments>;
  /** `x`,`y` is the point on the curve; `lx`,`ly` the left end of the label's baseline, placed clear of the other labels. */
  markers: Array<{ type: EventType; x: number; y: number; label: string; lx: number; ly: number; width: number; active?: boolean }>;
  stepLabels: Array<{ key: 'gas' | 'air'; x: number; y: number; text: string }>;
  projection: { bt: [Pt, Pt] | null; et: [Pt, Pt] | null };
}

const PAD = { left: 34, top: 8, right: 30, bottom: 18 };
const LANE_FRACTION = 0.3;
const ROR_MIN_SCALE = 25;
const ROR_MAX_SCALE = 40;
const ROR_STEP = 5;
/** The height of an event label, and how far from its point it is tried, in turn: above, below, further above... */
export const LABEL_HEIGHT = 15;
const LABEL_OFFSETS = [-7, 19, -25, 37, -43, 55, -61];
/** Two gas (or air) changes closer than this on screen share one label: the newer one. */
const STEP_LABEL_SPACE = 46;
const PROJECT_WINDOW_S = 30;
const PROJECT_AHEAD_S = 60;
const MARKER_TYPES = ['CHARGE', 'TP', 'DRY_END', 'FC', 'SC', 'DROP'] as const;
type MarkerType = (typeof MARKER_TYPES)[number];

const isMarker = (type: EventType): type is MarkerType => (MARKER_TYPES as readonly string[]).includes(type);
const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** The runs of `value` over `samples`, in pixels. */
function segmentsOf(samples: Sample[], value: (s: Sample) => number | null | undefined, px: (t: number) => number, py: (v: number) => number): Segments {
  return readingRuns(samples, value).map((run) => run.map((p): Pt => [px(p.t), py(p.v)]));
}

/** A step line of the `key` values set by GAS_AIR events, held until `lastT`. */
function stepSegments(events: RoastEvent[], key: 'gas' | 'air', lastT: number, px: (t: number) => number, py: (p: number) => number): Segments {
  const sets = events
    .filter((e) => e.type === 'GAS_AIR' && finite(e.payload?.[key]))
    .map((e) => ({ t: e.t, v: e.payload?.[key] as number }))
    .sort((a, b) => a.t - b.t);
  const first = sets[0];
  if (!first) return [];
  const pts: Pt[] = [[px(first.t), py(first.v)]];
  let prev = first;
  for (const s of sets.slice(1)) {
    pts.push([px(s.t), py(prev.v)], [px(s.t), py(s.v)]);
    prev = s;
  }
  if (lastT > prev.t) pts.push([px(lastT), py(prev.v)]);
  return [pts];
}

/** A 60 s straight line from the last usable point, along the slope of the usable points in the final 30 s. */
function project(samples: Sample[], value: (s: Sample) => number | null, px: (t: number) => number, py: (v: number) => number): [Pt, Pt] | null {
  const end = samples[samples.length - 1];
  if (!end) return null;
  const usable = samples.filter((s) => s.t >= end.t - PROJECT_WINDOW_S && finite(value(s)));
  const a = usable[0];
  const b = usable[usable.length - 1];
  if (!a || !b || usable.length < 2 || b.t <= a.t) return null;
  const va = value(a) as number;
  const vb = value(b) as number;
  const slope = (vb - va) / (b.t - a.t);
  return [
    [px(b.t), py(vb)],
    [px(b.t + PROJECT_AHEAD_S), py(vb + slope * PROJECT_AHEAD_S)],
  ];
}

/** A label for each change of `key`, above the step it starts. */
function stepLabels(events: RoastEvent[], key: 'gas' | 'air', locale: Locale, px: (t: number) => number, py: (p: number) => number): ChartModel['stepLabels'] {
  const sets = events
    .filter((e) => e.type === 'GAS_AIR' && finite(e.payload?.[key]))
    .map((e) => ({ t: e.t, v: e.payload?.[key] as number }))
    .sort((a, b) => a.t - b.t);
  const out: ChartModel['stepLabels'] = [];
  let previous: number | null = null;
  for (const s of sets) {
    if (s.v === previous) continue;
    previous = s.v;
    const label = { key, x: px(s.t) + 3, y: py(s.v) - 3, text: t(locale, key === 'gas' ? 'web.chart.gas' : 'web.chart.air', { v: s.v }) };
    const last = out[out.length - 1];
    if (last && label.x - last.x < STEP_LABEL_SPACE) out[out.length - 1] = { ...label, x: last.x };
    else out.push(label);
  }
  return out;
}

type Marker = ChartModel['markers'][number];
type Plot = ChartModel['plot'];

/** Puts each label beside its point: left of it at the right edge, and above or below so that no two labels overlap. */
function placeLabels(points: Array<Pick<Marker, 'type' | 'x' | 'y' | 'label' | 'active'>>, plot: Plot, measure: (text: string) => number): Marker[] {
  const right = plot.left + plot.width;
  const bottom = plot.top + plot.height;
  const taken: Marker[] = [];
  for (const p of [...points].sort((a, b) => a.x - b.x)) {
    const width = measure(p.label);
    const lx = Math.max(plot.left, p.x + 6 + width > right ? p.x - 6 - width : p.x + 6);
    const free = (ly: number): boolean =>
      ly - LABEL_HEIGHT >= plot.top && ly <= bottom && taken.every((o) => lx >= o.lx + o.width || o.lx >= lx + width || ly - LABEL_HEIGHT >= o.ly || o.ly - LABEL_HEIGHT >= ly);
    const ly = LABEL_OFFSETS.map((d) => p.y + d).find(free) ?? Math.min(bottom, Math.max(plot.top + LABEL_HEIGHT, p.y - 7));
    taken.push({ ...p, lx, ly, width });
  }
  return taken;
}

/**
 * The idle trace is shown with no batch and no samples, and never on a frozen (finished batch) chart. `live` forces it
 * even with a batch: on the roast screen after Drop the operator watches the drum heat for the next Charge.
 */
export function showsPreview(batch: BatchMeta | null, samples: Sample[], frozen: boolean, live = false): boolean {
  return !frozen && (live || (batch === null && samples.length === 0));
}

export function buildChartModel(input: ChartInput): ChartModel {
  const { samples, overlay, events, nowT, locale } = input;
  const top = Math.max(PAD.top, input.padTop ?? 0);
  const plot = {
    left: PAD.left,
    top,
    width: Math.max(0, input.width - PAD.left - PAD.right),
    height: Math.max(0, input.height - top - PAD.bottom),
  };

  const lastSample = samples[samples.length - 1];
  const lastT = nowT ?? lastSample?.t ?? 0;
  const tMin = Math.min(0, samples[0]?.t ?? 0);
  const tMax = Math.max(720, Math.ceil((lastT + 90) / 60) * 60);

  let hottest = 0;
  for (const s of [...samples, ...(overlay ?? [])]) {
    if (finite(s.bt)) hottest = Math.max(hottest, s.bt);
    if (finite(s.et)) hottest = Math.max(hottest, s.et);
  }
  // The extras drawn share the axis; the overlay's are not drawn.
  for (const s of samples) {
    for (const key of input.extraKeys) {
      const v = s.extra?.[key];
      if (finite(v)) hottest = Math.max(hottest, v);
    }
  }
  const tempMax = Math.max(250, Math.ceil(hottest / 50) * 50);

  // A roast has no useful rate of rise, and no forecast, until its turning point: BT is still falling onto the beans.
  // The idle preview has no CHARGE and keeps both.
  const charged = events.some((e) => e.type === 'CHARGE');
  const turned = turnedAt(events);
  const rising = charged ? samples.filter((s) => turned !== undefined && s.t >= turned) : samples;

  // The RoR curve starts where the rate first climbs through 0: the 30 s window still reaches into the fall for a
  // moment after the turning point. A later negative rate (a stall) is drawn.
  const climbing = rising.findIndex((s) => finite(s.ror) && s.ror >= 0);
  const rorSamples = !charged ? samples : climbing < 0 ? [] : rising.slice(climbing);

  const bottom = plot.top + plot.height;
  const x = (tt: number): number => plot.left + ((tt - tMin) / (tMax - tMin)) * plot.width;
  const y = (temp: number): number => bottom - (temp / tempMax) * plot.height;
  const yPct = (p: number): number => bottom - (p / 100) * LANE_FRACTION * plot.height;
  const fastest = Math.max(0, ...rising.map((s) => (finite(s.ror) ? s.ror : 0)));
  const rorMax = Math.min(ROR_MAX_SCALE, Math.max(ROR_MIN_SCALE, Math.ceil(fastest / ROR_STEP) * ROR_STEP));
  const rorZero = yPct(100);
  const yRor = (v: number): number => rorZero - (v / rorMax) * (rorZero - plot.top);
  const ticksRor: number[] = [];
  for (let tick = 0; tick <= rorMax; tick += ROR_STEP) ticksRor.push(tick);

  const ticksT: number[] = [];
  for (let tick = Math.ceil(tMin / 60) * 60; tick <= tMax; tick += 60) ticksT.push(tick);
  const ticksTemp: number[] = [];
  for (let tick = 0; tick <= tempMax; tick += 50) ticksTemp.push(tick);

  const extras: Record<string, Segments> = {};
  for (const key of input.extraKeys) extras[key] = segmentsOf(samples, (s) => s.extra?.[key], x, y);

  // An event with no BT (a lost bean sensor) keeps its marker: at ET, else on the bottom of the plot. Its label then has
  // no temperature, so an ET value is never read as BT.
  const points: Array<Pick<Marker, 'type' | 'x' | 'y' | 'label' | 'active'>> = [];
  for (const e of events) {
    if (!isMarker(e.type)) continue;
    const name = t(locale, `web.mark.${e.type}`);
    points.push({
      type: e.type,
      x: x(e.t),
      y: finite(e.bt) ? y(e.bt) : finite(e.et) ? y(e.et) : bottom,
      label: finite(e.bt) ? `${name} ${formatNumber(locale, e.bt, 1)}°` : name,
      ...(e.type === input.activeMark && { active: true }),
    });
  }

  return {
    plot,
    tMax,
    tMin,
    tempMax,
    x,
    y,
    yPct,
    yRor,
    ticksRor,
    ticksT,
    ticksTemp,
    bt: segmentsOf(samples, (s) => s.bt, x, y),
    et: segmentsOf(samples, (s) => s.et, x, y),
    ror: segmentsOf(rorSamples, (s) => s.ror, x, yRor),
    overlay: overlay ? segmentsOf(overlay, (s) => s.bt, x, y) : [],
    gas: stepSegments(events, 'gas', lastT, x, yPct),
    air: stepSegments(events, 'air', lastT, x, yPct),
    extras,
    markers: placeLabels(points, plot, input.measure ?? ((s) => s.length * 7)),
    stepLabels: [...stepLabels(events, 'gas', locale, x, yPct), ...stepLabels(events, 'air', locale, x, yPct)],
    projection: input.frozen
      ? { bt: null, et: null }
      : { bt: project(rising, (s) => s.bt, x, y), et: project(rising, (s) => s.et, x, y) },
  };
}
