import { readingRuns, type EventType, type SeriesPoint } from '@roast/core';
import type { BatchData } from '@roast/protocol';
import { escapeHtml } from './escape.js';

const COLORS = { bt: '#d62728', et: '#1f77b4', ror: '#2ca02c' };
const FONT = 'DejaVu Sans, sans-serif';

const ROR_MIN = -5;
const ROR_MAX = 30;

const MARGIN = { left: 90, right: 90, top: 90, bottom: 80 };

/** Event type -> chart label. CHARGE (t = 0, the left edge) and the free-text events get no marker. */
const LABELS: Partial<Record<EventType, string>> = { TP: 'TP', DRY_END: 'DE', FC: 'FC', SC: 'SC', DROP: 'DROP' };

const f = (n: number): string => n.toFixed(1);

/** XML 1.0 forbids these control characters; they make the whole SVG unparsable. */
const XML_ILLEGAL = /[\x00-\x08\x0B\x0C\x0E-\x1F]/g;

/** A reading that can be drawn; NaN, Infinity and null are all treated as a missing reading. */
const num = (v: number | null): number | null => (v !== null && Number.isFinite(v) ? v : null);

function mmss(seconds: number): string {
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  return `${String(m).padStart(2, '0')}:${String(total - m * 60).padStart(2, '0')}`;
}

type Point = { t: number; v: number | null };

/** The runs a polyline can draw: a run of one point draws nothing and is left out. */
export function runs(points: Point[]): SeriesPoint[][] {
  return readingRuns(points, (p) => p.v).filter((run) => run.length >= 2);
}

/**
 * The roast chart as an SVG string, drawn from CHARGE (t = 0) to the last sample: BT and ET on the left axis (°C),
 * RoR on the right axis (°C/min, clamped to -5..30), a dashed line and a label for each event.
 */
export function chartSvg(b: BatchData, o: { width: number; height: number; title: string }): string {
  const { width, height } = o;
  const plot = {
    x0: MARGIN.left,
    x1: width - MARGIN.right,
    y0: MARGIN.top,
    y1: height - MARGIN.bottom,
  };

  const samples = b.samples
    .filter((s) => Number.isFinite(s.t) && s.t >= 0)
    .map((s) => ({ t: s.t, bt: num(s.bt), et: num(s.et), ror: num(s.ror) }));
  const events = b.events.filter(
    (e) => e.type !== 'CHARGE' && LABELS[e.type] !== undefined && Number.isFinite(e.t) && e.t >= 0,
  );

  const lastT = samples.length > 0 ? samples[samples.length - 1]!.t : 0;
  const xMax = Math.max(60, lastT, ...events.map((e) => e.t));
  let maxTemp = 0;
  for (const s of samples) maxTemp = Math.max(maxTemp, s.bt ?? 0, s.et ?? 0);
  const yMax = Math.min(500, Math.max(250, maxTemp + 10)); // capped: an absurd reading must not make the grid loop endless

  const px = (t: number): number => plot.x0 + (t / xMax) * (plot.x1 - plot.x0);
  const pyTemp = (v: number): number => plot.y1 - (Math.min(yMax, Math.max(0, v)) / yMax) * (plot.y1 - plot.y0);
  const pyRor = (v: number): number =>
    plot.y1 - ((Math.min(ROR_MAX, Math.max(ROR_MIN, v)) - ROR_MIN) / (ROR_MAX - ROR_MIN)) * (plot.y1 - plot.y0);

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<text x="${plot.x0}" y="40" font-size="28" font-weight="bold" fill="#222222">${escapeHtml(o.title.replace(XML_ILLEGAL, ''))}</text>`,
  );

  // Grid and the left axis (temperature).
  for (let v = 0; v <= yMax; v += 50) {
    const y = f(pyTemp(v));
    out.push(
      `<line x1="${plot.x0}" y1="${y}" x2="${plot.x1}" y2="${y}" stroke="#e0e0e0" stroke-width="1"/>`,
      `<text x="${plot.x0 - 10}" y="${f(pyTemp(v) + 5)}" font-size="16" text-anchor="end" fill="#444444">${v}</text>`,
    );
  }
  out.push(
    `<text x="24" y="${f((plot.y0 + plot.y1) / 2)}" font-size="18" text-anchor="middle" fill="#444444" transform="rotate(-90 24 ${f((plot.y0 + plot.y1) / 2)})">°C</text>`,
  );

  // The right axis (RoR).
  for (let v = ROR_MIN; v <= ROR_MAX; v += 5) {
    out.push(
      `<text x="${plot.x1 + 10}" y="${f(pyRor(v) + 5)}" font-size="16" text-anchor="start" fill="${COLORS.ror}">${v}</text>`,
    );
  }
  out.push(
    `<text x="${width - 24}" y="${f((plot.y0 + plot.y1) / 2)}" font-size="18" text-anchor="middle" fill="${COLORS.ror}" transform="rotate(90 ${width - 24} ${f((plot.y0 + plot.y1) / 2)})">°C/min</text>`,
  );

  // The X axis: mm:ss from CHARGE, a tick every 60 s.
  for (let t = 0; t <= xMax; t += 60) {
    const x = f(px(t));
    out.push(
      `<line x1="${x}" y1="${plot.y1}" x2="${x}" y2="${plot.y1 + 6}" stroke="#444444" stroke-width="1"/>`,
      `<text x="${x}" y="${plot.y1 + 26}" font-size="16" text-anchor="middle" fill="#444444">${mmss(t)}</text>`,
    );
  }
  out.push(
    `<rect x="${plot.x0}" y="${plot.y0}" width="${plot.x1 - plot.x0}" height="${plot.y1 - plot.y0}" fill="none" stroke="#444444" stroke-width="1"/>`,
  );

  // Events: a dashed line and a label.
  for (const e of events) {
    const x = f(px(e.t));
    out.push(
      `<line x1="${x}" y1="${plot.y0}" x2="${x}" y2="${plot.y1}" stroke="#666666" stroke-width="1.5" stroke-dasharray="6 4"/>`,
      `<text x="${x}" y="${plot.y0 - 8}" font-size="16" font-weight="bold" text-anchor="middle" fill="#222222">${LABELS[e.type]}</text>`,
    );
  }

  // Series. A null reading breaks the line.
  const series: Array<{ color: string; width: number; points: Point[]; y: (v: number) => number }> = [
    { color: COLORS.et, width: 3, points: samples.map((s) => ({ t: s.t, v: s.et })), y: pyTemp },
    { color: COLORS.bt, width: 3, points: samples.map((s) => ({ t: s.t, v: s.bt })), y: pyTemp },
    { color: COLORS.ror, width: 2, points: samples.map((s) => ({ t: s.t, v: s.ror })), y: pyRor },
  ];
  for (const sr of series) {
    for (const run of runs(sr.points)) {
      const pts = run.map((p) => `${f(px(p.t))},${f(sr.y(p.v))}`).join(' ');
      out.push(
        `<polyline points="${pts}" fill="none" stroke="${sr.color}" stroke-width="${sr.width}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
    }
  }

  // Legend, top right.
  const legend: Array<[string, string]> = [['BT', COLORS.bt], ['ET', COLORS.et], ['RoR', COLORS.ror]];
  let lx = plot.x1 - 260;
  for (const [name, color] of legend) {
    out.push(
      `<line x1="${lx}" y1="30" x2="${lx + 36}" y2="30" stroke="${color}" stroke-width="4"/>`,
      `<text x="${lx + 44}" y="36" font-size="18" fill="#222222">${name}</text>`,
    );
    lx += 90;
  }

  out.push('</svg>');
  return out.join('\n');
}
