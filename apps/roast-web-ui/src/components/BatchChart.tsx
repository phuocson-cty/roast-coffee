import { useMemo, useRef } from 'react';
import type { MarkType, RoastEvent, Sample } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import type { ChannelInfo } from '@roast/protocol/browser';
import { chartKeys } from '../chart/channels';
import { buildChartModel } from '../chart/chartModel';
import { ChartCanvas, measureLabel, type CurveVisibility } from '../chart/ChartCanvas';
import type { ThemeTokens } from '../theme/tokens';
import { useElementSize } from '../useElementSize';

export interface BatchChartProps {
  samples: Sample[];
  events: RoastEvent[];
  locale: Locale;
  tokens: ThemeTokens;
  channels: ChannelInfo[];
  activeMark?: MarkType | null;
}

/** The curve of a stored batch: frozen (no projection), no reference, all drawn curves on. The box is sized by the grid. */
export function BatchChart({ samples, events, locale, tokens, channels, activeMark = null }: BatchChartProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { width, height } = useElementSize(boxRef);

  const extraKeys = useMemo(() => chartKeys(channels, Object.keys(samples.find((s) => s.extra)?.extra ?? {})), [channels, samples]);
  const extraKey = extraKeys.join('\u0000');

  const model = useMemo(
    () => buildChartModel({ samples, overlay: null, events, nowT: null, width, height, locale, extraKeys, frozen: true, measure: measureLabel, activeMark }),
    // `extraKeys` is rebuilt with `samples` and `channels`; its content (extraKey) is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [samples, events, width, height, locale, extraKey, activeMark],
  );
  const curves = useMemo<CurveVisibility>(() => ({ bt: true, et: true, ror: true, overlay: false, gas: true, air: true, extras: extraKeys }), [extraKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={boxRef} className="card chartbox">
      <ChartCanvas model={model} tokens={tokens} curves={curves} width={width} height={height} label={t(locale, 'web.chart.label')} />
    </div>
  );
}
