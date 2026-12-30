import { useEffect, useRef } from 'react';
import type { ThemeTokens } from '../theme/tokens';
import type { ChartModel, Pt, Segments } from './chartModel';

export interface CurveVisibility {
  bt: boolean;
  et: boolean;
  ror: boolean;
  overlay: boolean;
  gas: boolean;
  air: boolean;
  /** Keys of `model.extras` to draw. */
  extras: string[];
}

export interface ChartCanvasProps {
  model: ChartModel;
  tokens: ThemeTokens;
  curves: CurveVisibility;
  /** CSS pixels; the size `model` was built for. */
  width: number;
  height: number;
  label?: string;
}

const FONT = '13px system-ui, sans-serif';
const LABEL_FONT = '700 13px system-ui, sans-serif';

let measurer: CanvasRenderingContext2D | null = null;

/** The painted width of an event label, for `buildChartModel` to place the labels with. */
export function measureLabel(text: string): number {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return text.length * 7;
  measurer.font = LABEL_FONT;
  return measurer.measureText(text).width;
}

function stroke(ctx: CanvasRenderingContext2D, segments: Segments, color: string, width: number, dash: number[] = []): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  for (const seg of segments) {
    const first = seg[0];
    if (!first) continue;
    if (seg.length === 1) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(first[0], first[1], width / 2 + 0.5, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(first[0], first[1]);
    for (const p of seg.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.stroke();
  }
  ctx.restore();
}

/** Paints `model` onto `ctx`, whose transform already maps one unit to one CSS pixel. */
export function drawChart(ctx: CanvasRenderingContext2D, model: ChartModel, tokens: ThemeTokens, curves: CurveVisibility, cssW: number, cssH: number): void {
  const { plot } = model;
  ctx.clearRect(0, 0, cssW, cssH);

  // Grid and axis labels.
  ctx.save();
  ctx.font = FONT;
  ctx.fillStyle = tokens.dim;
  ctx.strokeStyle = tokens.line;
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const temp of model.ticksTemp) {
    const yy = Math.round(model.y(temp)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(plot.left, yy);
    ctx.lineTo(plot.left + plot.width, yy);
    ctx.stroke();
    ctx.fillText(String(temp), plot.left - 4, yy);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const tt of model.ticksT) {
    const xx = Math.round(model.x(tt)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(xx, plot.top);
    ctx.lineTo(xx, plot.top + plot.height);
    ctx.stroke();
    ctx.fillText(String(tt / 60), xx, plot.top + plot.height + 3);
  }
  // The RoR scale, on the right.
  if (curves.ror) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = tokens.ror;
    for (const v of model.ticksRor) ctx.fillText(String(v), plot.left + plot.width + 5, model.yRor(v));
  }
  ctx.restore();

  // Gas/air lane background.
  ctx.save();
  ctx.fillStyle = tokens.line;
  ctx.globalAlpha = 0.35;
  const laneTop = model.yPct(100);
  ctx.fillRect(plot.left, laneTop, plot.width, plot.top + plot.height - laneTop);
  ctx.restore();

  // Curves, clipped to the plot.
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, plot.width, plot.height);
  ctx.clip();
  if (curves.overlay) stroke(ctx, model.overlay, tokens.ref, 1.5, [6, 4]);
  if (curves.ror) stroke(ctx, model.ror, tokens.ror, 1);
  if (curves.et) stroke(ctx, model.et, tokens.et, 1.6);
  if (curves.bt) stroke(ctx, model.bt, tokens.bt, 2.2);
  const proj = (line: [Pt, Pt] | null, color: string): void => {
    if (line) stroke(ctx, [line], color, 1.4, [4, 4]);
  };
  if (curves.bt) proj(model.projection.bt, tokens.bt);
  if (curves.et) proj(model.projection.et, tokens.et);
  if (curves.gas) stroke(ctx, model.gas, tokens.et, 1.3);
  if (curves.air) stroke(ctx, model.air, tokens.bt, 1.3);
  for (const key of curves.extras) {
    const segs = model.extras[key];
    if (segs) stroke(ctx, segs, tokens.dim, 1);
  }
  ctx.restore();

  // Text over the curves has a halo of the panel colour, so a line behind it cannot cross it out.
  const write = (text: string, x: number, y: number, color: string): void => {
    ctx.strokeStyle = tokens.panel;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };

  // Gas and air values at each change.
  ctx.save();
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  for (const l of model.stepLabels) {
    if (l.key === 'gas' ? curves.gas : curves.air) write(l.text, l.x, l.y, l.key === 'gas' ? tokens.et : tokens.bt);
  }
  ctx.restore();

  // Event markers: a faint line down the chart, a dot on the curve and the label placed by the model.
  ctx.save();
  ctx.font = LABEL_FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  for (const m of model.markers) {
    stroke(ctx, [[[m.x, plot.top], [m.x, plot.top + plot.height]]], m.active ? tokens.accent : tokens.ref, m.active ? 2 : 1, [2, 4]);
  }
  for (const m of model.markers) {
    ctx.fillStyle = tokens.accent;
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.active ? 7 : 4, 0, Math.PI * 2);
    ctx.fill();
    write(m.label, m.lx, m.ly, tokens.text);
  }
  ctx.restore();
}

/**
 * A canvas of exactly `width` x `height` CSS pixels, painted when the model, the theme or the size changes. The size comes
 * from the parent's measurement (the one `buildChartModel` used), never from the canvas itself, so it cannot feed back
 * into its own container: the canvas is out of flow (absolute) inside a `position: relative` box of a fixed size.
 */
export function ChartCanvas({ model, tokens, curves, width, height, label }: ChartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(width * dpr);
    const ph = Math.round(height * dpr);
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawChart(ctx, model, tokens, curves, width, height);
  }, [model, tokens, curves, width, height]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      style={{ position: 'absolute', left: 0, top: 0, display: 'block', width: `${width}px`, height: `${height}px` }}
    />
  );
}
