import type { ChannelInfo } from '@roast/protocol/browser';

/** Extra channels to show as cards: the listed ones except BT and ET, then any key the reading has that is not listed. */
export function extraCards(channels: ChannelInfo[], extra: Record<string, number | null> | undefined): Array<{ key: string; label: string; value: number | null }> {
  const listed = new Set(channels.map((c) => c.name));
  return [
    ...channels.filter((c) => c.name !== 'BT' && c.name !== 'ET').map((c) => ({ key: c.name, label: c.label, value: extra?.[c.name] ?? null })),
    ...Object.entries(extra ?? {})
      .filter(([key]) => !listed.has(key))
      .map(([key, value]) => ({ key, label: key, value })),
  ];
}

/** Extra keys to draw: those present, minus channels with chart false. */
export function chartKeys(channels: ChannelInfo[], present: string[]): string[] {
  const hidden = new Set(channels.filter((c) => !c.chart).map((c) => c.name));
  return present.filter((key) => !hidden.has(key));
}
