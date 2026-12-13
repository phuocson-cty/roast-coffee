import type { RoastEvent } from '@roast/core';
import type { MessageKey } from '@roast/i18n';

export interface LegendEntry {
  /** Also the CSS class of its line (`l-bt`). */
  id: 'bt' | 'et' | 'ror' | 'ref' | 'g' | 'a';
  /** Null for RoR, which is written the same in every language. */
  labelKey: MessageKey | null;
}

/** The lines the chart can name. Gas and air only when the running batch has them (the idle trace draws no marks). */
export function legendEntries(running: boolean, events: RoastEvent[]): LegendEntry[] {
  const has = (key: 'gas' | 'air'): boolean => running && events.some((e) => e.type === 'GAS_AIR' && typeof e.payload?.[key] === 'number');
  const entries: LegendEntry[] = [
    { id: 'bt', labelKey: 'web.card.bt' },
    { id: 'et', labelKey: 'web.card.et' },
    { id: 'ror', labelKey: null },
    { id: 'ref', labelKey: 'web.legend.ref' },
  ];
  if (has('gas')) entries.push({ id: 'g', labelKey: 'web.legend.gas' });
  if (has('air')) entries.push({ id: 'a', labelKey: 'web.legend.air' });
  return entries;
}
