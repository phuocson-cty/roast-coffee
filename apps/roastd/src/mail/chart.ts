import type { EventType } from '@roast/core';
import type { BatchData } from '@roast/protocol';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { escapeHtml, runs } from '@roast/export';

/**
 * The small chart shown inside the report mail: bean temperature only, the phases shaded, each mark named. The detailed
 * chart (ET, RoR) goes along as an attachment. Drawn at twice the size it is shown, so it stays sharp on a phone.
 */
export const WIDTH = 1040;
export const HEIGHT = 500;

export const PHASE_COLORS = { drying: '#c8962e', maillard: '#b0602a', development: '#5e3220' } as const;

const FONT = 'DejaVu Sans, Arial, sans-serif';
const INK = '#2b211c';
const MUTED = '#7a6a60';
const RULE = '#e8ddd2';
const LINE = '#8a4b2a';
const PLOT = { x0: 80, x1: WIDTH - 24, y0: 56, y1: HEIGHT - 56 };
const LABEL_SIZE = 26;

const MARKS: Partial<Record<EventType, MessageKey>> = {
  TP: 'mail.chart.tp',
  DRY_END: 'mail.chart.dryEnd',
  FC: 'mail.chart.fc',
  SC: 'mail.chart.sc',
  DROP: 'mail.chart.drop',
};

const f = (n: number): string => n.toFixed(1);

interface Box { x0: number; x1: number; y0: number; y1: number }
const hits = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** The SVG, or null when the batch holds fewer than two bean readings from CHARGE on (nothing to draw). */
export function mailChartSvg(b: BatchData, locale: Locale): string | null {
  const points = b.samples.filter(
    (s): s is typeof s & { bt: number } => Number.isFinite(s.t) && s.t >= 0 && s.bt !== null && Number.isFinite(s.bt),
  );
  if (points.length < 2) return null;

  const marks = b.events.filter((e) => MARKS[e.type] !== undefined && Number.isFinite(e.t) && e.t >= 0);
  const xMax = Math.max(60, points[points.length - 1]!.t, ...marks.map((e) => e.t));
  const temps = points.map((p) => p.bt);
  // Whole fifties around the readings, held inside 0..500 so that an absurd reading cannot make the grid endless.
  const lo = Math.max(0, Math.floor((Math.min(...temps) - 15) / 50) * 50);
  const hi = Math.max(lo + 50, Math.min(500, Math.ceil((Math.max(...temps) + 20) / 50) * 50));

  const px = (at: number): number => PLOT.x0 + (at / xMax) * (PLOT.x1 - PLOT.x0);
  const py = (v: number): number => PLOT.y1 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (PLOT.y1 - PLOT.y0);

  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="${FONT}">`,
    `<rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" fill="#ffffff"/>`,
  ];

  const dry = marks.find((e) => e.type === 'DRY_END')?.t;
  const fc = marks.find((e) => e.type === 'FC')?.t;
  const band = (from: number, to: number, color: string): void => {
    if (to <= from) return;
    out.push(`<rect x="${f(px(from))}" y="${PLOT.y0}" width="${f(px(to) - px(from))}" height="${PLOT.y1 - PLOT.y0}" fill="${color}" fill-opacity="0.10"/>`);
  };
  const dryingEnd = dry ?? fc; // Dry end not marked: drying runs up to First crack, as on the web
  if (dryingEnd !== undefined) band(0, dryingEnd, PHASE_COLORS.drying);
  if (dry !== undefined) band(dry, fc ?? xMax, PHASE_COLORS.maillard);
  if (fc !== undefined) band(fc, xMax, PHASE_COLORS.development);

  for (let v = lo; v <= hi; v += 50) {
    out.push(
      `<line x1="${PLOT.x0}" y1="${f(py(v))}" x2="${PLOT.x1}" y2="${f(py(v))}" stroke="${RULE}" stroke-width="2"/>`,
      `<text x="${PLOT.x0 - 12}" y="${f(py(v) + 8)}" font-size="22" text-anchor="end" fill="${MUTED}">${v}°</text>`,
    );
  }
  const step = xMax > 480 ? 180 : 60;
  for (let at = 0; at <= xMax; at += step) {
    out.push(`<text x="${f(px(at))}" y="${HEIGHT - 16}" font-size="22" text-anchor="middle" fill="${MUTED}">${at / 60}'</text>`);
  }

  // One line per run of readings: where the bean probe gave nothing there is a gap, as in the attached chart.
  const series = b.samples.filter((s) => Number.isFinite(s.t) && s.t >= 0).map((s) => ({ t: s.t, v: s.bt }));
  for (const run of runs(series)) {
    const path = run.map((p) => `${f(px(p.t))},${f(py(p.v))}`).join(' ');
    out.push(`<polyline points="${path}" fill="none" stroke="${LINE}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>`);
  }

  // Each mark sits on the curve; its name goes to the first of a few places that is free of the names before it.
  const taken: Box[] = [];
  for (const e of [...marks].sort((a, z) => a.t - z.t)) {
    const bt = e.bt ?? points.reduce((best, p) => (Math.abs(p.t - e.t) < Math.abs(best.t - e.t) ? p : best)).bt;
    const x = px(e.t);
    const y = py(bt);
    const label = t(locale, MARKS[e.type]!);
    const width = label.length * LABEL_SIZE * 0.6;
    const left = Math.min(PLOT.x1 - width, Math.max(PLOT.x0 + 4, x - width / 2));
    const below = e.type === 'TP';
    const offsets = below ? [40, -20, 72, -52] : [-20, 40, -52, 72];
    const boxAt = (dy: number): Box => ({ x0: left, x1: left + width, y0: y + dy - LABEL_SIZE, y1: y + dy + 4 });
    const fits = (dy: number): boolean => boxAt(dy).y0 >= 0 && boxAt(dy).y1 <= PLOT.y1 + 4 && !taken.some((o) => hits(o, boxAt(dy)));
    const dy = offsets.find(fits) ?? offsets[0]!;
    taken.push(boxAt(dy));
    out.push(
      `<circle cx="${f(x)}" cy="${f(y)}" r="9" fill="#ffffff" stroke="${INK}" stroke-width="4"/>`,
      `<text x="${f(left)}" y="${f(y + dy)}" font-size="${LABEL_SIZE}" fill="${INK}">${escapeHtml(label)}</text>`,
    );
  }

  out.push('</svg>');
  return out.join('\n');
}
