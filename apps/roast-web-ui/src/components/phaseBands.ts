import { phaseSpans } from '@roast/core';
import { fmt, type ViewModel } from '@roast/client';
import { t } from '@roast/i18n';
import { formatNumber } from '../numfmt';

export interface PhaseBand {
  id: 'drying' | 'maillard' | 'development';
  /** Share of the elapsed time. */
  pct: number;
  /** Name, time spent and share. The development share is the live DTR. */
  text: string;
  /** The phase the roast is in. */
  current: boolean;
}

export function phaseBands(view: ViewModel): PhaseBand[] {
  if (view.batch === null) return [];
  const { locale } = view;
  // An event can be stamped a moment after the last tick's time: the horizon never ends before the newest event.
  const spans = phaseSpans(view.events, Math.max(view.nowT ?? 0, ...view.events.map((e) => e.t)));
  const bands: PhaseBand[] = [];
  for (const id of ['drying', 'maillard', 'development'] as const) {
    const span = spans[id];
    if (!span || span.pct <= 0) continue;
    const share = id === 'development' && view.dtr !== null ? formatNumber(locale, view.dtr, 1) : formatNumber(locale, span.pct, 0);
    bands.push({ id, pct: Math.min(100, span.pct), text: `${t(locale, `web.phase.${id}`)} ${fmt.elapsed(span.seconds)} · ${share}%`, current: false });
  }
  const last = bands.at(-1);
  if (last) last.current = true;
  return bands;
}
