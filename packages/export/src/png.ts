import { Resvg } from '@resvg/resvg-js';

/** Renders an SVG string to a PNG at its own size. Missing fonts fall back to the system's sans-serif. */
export function renderPng(svg: string): Buffer {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' },
  });
  return resvg.render().asPng();
}
