import { describe, expect, test } from 'vitest';
import { initialView, type ViewModel } from '@roast/client';
import { cardCells } from '../src/components/cards';

const view = (over: Partial<ViewModel>): ViewModel => ({ ...initialView, locale: 'vi', ...over });

describe('cardCells', () => {
  test('orders bt, time, rorBt (big), then et, dtr and the extra channels, with vi decimal commas', () => {
    const cells = cardCells(
      view({
        live: { at: 0, t: 508, bt: 193.94, et: null, ror: 9.64, extra: { CT: 142.5 } },
        nowT: 508,
        dtr: 9.2,
      }),
    );
    expect(cells.map((c) => c.id)).toEqual(['bt', 'time', 'rorBt', 'et', 'dtr', 'CT']);
    expect(cells.map((c) => c.value)).toEqual(['193,9', '08:28', '+9,6', '—', '9,2', '142,5']);
    expect(cells.filter((c) => c.big).map((c) => c.id)).toEqual(['bt', 'time', 'rorBt']);
    expect(cells.find((c) => c.id === 'CT')).toMatchObject({ label: 'CT', labelKey: null, unit: '°C', tone: 'plain' });
    expect(cells.find((c) => c.id === 'bt')).toMatchObject({ labelKey: 'web.card.bt', tone: 'bt' });
  });

  test('a listed channel keeps its cell while its sensor drops, so no card jumps', () => {
    const channels = [
      { name: 'BT', label: 'BT', chart: true },
      { name: 'ET', label: 'ET', chart: true },
      { name: 'CT', label: 'Cooling', chart: false },
    ];
    const base = { at: 0, t: 10, bt: null, et: null, ror: null };
    const shown = [null, base, { ...base, extra: { CT: null } }, { ...base, extra: { CT: 70 } }].map((live) => cardCells(view({ channels, live })));
    for (const cells of shown) expect(cells.map((c) => c.id)).toEqual(['bt', 'time', 'rorBt', 'et', 'dtr', 'CT']);
    expect(shown.map((cells) => cells.at(-1)?.value)).toEqual(['—', '—', '—', '70,0']);
    expect(shown[0]?.at(-1)).toMatchObject({ label: 'Cooling', labelKey: null, unit: '°C', tone: 'plain' });
  });

  test('has no RoR ET card', () => {
    expect(cardCells(view({ live: null })).map((c) => c.id)).not.toContain('rorEt');
  });

  test('an en view uses a decimal point', () => {
    const cells = cardCells(view({ locale: 'en', live: { at: 0, t: 10, bt: 100.25, et: 120, ror: -1.04 }, nowT: 10, dtr: null }));
    expect(cells.map((c) => c.value)).toEqual(['100.3', '00:10', '-1.0', '120.0', '—']);
  });

  test('no live reading is a dash in every cell, never 0', () => {
    const cells = cardCells(view({ live: null, nowT: null, dtr: null }));
    expect(cells.map((c) => c.id)).toEqual(['bt', 'time', 'rorBt', 'et', 'dtr']);
    for (const c of cells) expect(c.value).toBe('—');
  });
});
