import { fmt, type ViewModel } from '@roast/client';
import { t, type MessageKey } from '@roast/i18n';
import { extraCards } from '../chart/channels';
import { turnedAt } from '../chart/turned';
import { formatNumber, formatSigned } from '../numfmt';

export interface CardCell {
  id: string;
  /** Translated label; null for an extra channel, which carries its own `label`. */
  labelKey: MessageKey | null;
  label?: string;
  value: string;
  /** Shown beside the label, so the number has the whole width of its card. */
  unit: string;
  tone: 'bt' | 'et' | 'ror' | 'plain';
  /** Big cards are read from across the room. */
  big: boolean;
}

const MISSING = '—';

/**
 * The stat cards, in screen order: BT, time and RoR BT (big), then ET, DTR and one per extra channel (see `extraCards`).
 * roastd sends no ET RoR, so there is no RoR ET card. A missing reading is an em dash, never 0. During a batch the RoR
 * is a dash until the turning point: before it the figure is only the beans cooling the probe.
 */
export function cardCells(view: ViewModel): CardCell[] {
  const { locale, live } = view;
  const one = (v: number | null | undefined): string => formatNumber(locale, v ?? null, 1);
  const time = live !== null && view.nowT !== null ? fmt.elapsed(view.nowT) : MISSING;
  const falling = view.batch !== null && turnedAt(view.events) === undefined;
  const ror = falling ? MISSING : formatSigned(locale, live?.ror ?? null, 1);
  const cells: CardCell[] = [
    { id: 'bt', labelKey: 'web.card.bt', value: one(live?.bt), unit: '°C', tone: 'bt', big: true },
    { id: 'time', labelKey: 'web.card.time', value: time, unit: '', tone: 'plain', big: true },
    { id: 'rorBt', labelKey: 'web.card.rorBt', value: ror, unit: t(locale, 'web.unit.ror'), tone: 'ror', big: true },
    { id: 'et', labelKey: 'web.card.et', value: one(live?.et), unit: '°C', tone: 'et', big: false },
    { id: 'dtr', labelKey: 'web.card.dtr', value: live === null ? MISSING : one(view.dtr), unit: '%', tone: 'plain', big: false },
  ];
  for (const c of extraCards(view.channels, live?.extra)) {
    cells.push({ id: c.key, labelKey: null, label: c.label, value: one(c.value), unit: '°C', tone: 'plain', big: false });
  }
  return cells;
}
