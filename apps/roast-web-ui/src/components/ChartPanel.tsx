import { useMemo, useRef } from 'react';
import type { MarkType, Sample } from '@roast/core';
import type { ViewModel } from '@roast/client';
import { t } from '@roast/i18n';
import { chartKeys } from '../chart/channels';
import { buildChartModel, showsPreview } from '../chart/chartModel';
import { ChartCanvas, measureLabel, type CurveVisibility } from '../chart/ChartCanvas';
import type { ThemeTokens } from '../theme/tokens';
import { useElementSize } from '../useElementSize';

/** Idle: the last 3 minutes of readings, with the newest at 0 and older ones before it. */
const PREVIEW_SECONDS = 180;

function previewSamples(view: ViewModel): Sample[] {
  const last = view.preview.at(-1);
  if (!last) return [];
  return view.preview
    .map((p) => ({ t: (p.at - last.at) / 1000, bt: p.bt, et: p.et, ror: p.ror, ...(p.extra && { extra: p.extra }) }))
    .filter((s) => s.t >= -PREVIEW_SECONDS);
}

/**
 * The curve. The box is sized by the grid (never by the canvas); it is measured here and the same size feeds both the
 * chart model and the canvas, so the plot and the pixels always agree.
 */
export function ChartPanel({ view, tokens, frozen = false, live = false, padTop = 0, activeMark = null }: { view: ViewModel; tokens: ThemeTokens; frozen?: boolean; live?: boolean; padTop?: number; activeMark?: MarkType | null }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { width, height } = useElementSize(boxRef);

  const extraKeys = useMemo(() => chartKeys(view.channels, Object.keys(view.live?.extra ?? {})), [view.channels, view.live?.extra]);
  const extraKey = extraKeys.join('\u0000');
  const showPreview = showsPreview(view.batch, view.samples, frozen, live);

  const model = useMemo(
    () =>
      buildChartModel({
        samples: showPreview ? previewSamples(view) : view.samples,
        overlay: view.overlay,
        // The idle trace has no marks: the events of the batch just dropped belong to its own curve.
        events: showPreview ? [] : view.events,
        nowT: showPreview || frozen ? null : view.nowT,
        width,
        height,
        locale: view.locale,
        extraKeys,
        frozen,
        measure: measureLabel,
        padTop,
        activeMark,
      }),
    // `view` as a whole changes on every push; these are the fields the model reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showPreview, frozen, view.samples, view.preview, view.overlay, view.events, view.nowT, view.locale, width, height, extraKey, padTop, activeMark],
  );
  const curves = useMemo<CurveVisibility>(() => ({ bt: true, et: true, ror: true, overlay: true, gas: true, air: true, extras: extraKeys }), [extraKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={boxRef} className="card chartbox">
      <ChartCanvas model={model} tokens={tokens} curves={curves} width={width} height={height} label={t(view.locale, 'web.chart.label')} />
    </div>
  );
}
