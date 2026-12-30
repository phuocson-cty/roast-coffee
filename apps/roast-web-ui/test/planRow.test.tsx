import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { PlanItem } from '@roast/core';
import { knownCoffees, PlanRow } from '../src/components/PlanRow';
import { asksForDay } from '../src/screens/DayStartScreen';

const item = (id: string, lot: string, left: number): PlanItem => ({ id, lot, species: 'robusta', weightKg: 15, left, done: 0 });
const row = (items: PlanItem[], nextId: string | null): string =>
  renderToStaticMarkup(<PlanRow locale="vi" items={items} nextId={nextId} recent={[]} fallback={{ lot: 'r xô cũ', species: null, weightKg: 30 }} enabled send={async () => ({ ok: true, value: null })} onError={() => {}} />);

test('the coffees that are left, with the next one pressed', () => {
  const html = row([item('a', 'r xô cũ', 0), item('b', 'Cầu Đất', 2), item('c', 'Honey', 1)], 'c');
  expect(html).not.toContain('r xô cũ');
  expect(html).toContain('còn 2 mẻ');
  expect(html).toMatch(/aria-pressed="true"[^>]*><strong>Honey/);
});

test('a finished list says what the next batch will be recorded as', () => {
  const html = row([item('a', 'Cầu Đất', 0)], null);
  expect(html).toContain('Hết danh sách');
  expect(html).toContain('r xô cũ');
});

test('a coffee is offered once, however it was typed', () => {
  const c = (lot: string) => ({ lot, species: 'arabica' as const, weightKg: 15 });
  expect(knownCoffees([c('Cầu Đất')], [c(' cầu đất'), c('Honey')]).map((k) => k.lot)).toEqual(['Cầu Đất', 'Honey']);
});

test('the start of the day is asked only with nothing in the drum and no day running', () => {
  const snapshot = { plan: { items: [], nextId: null }, day: null } as never;
  expect(asksForDay({ state: 'IDLE', batch: null, snapshot }, 0)).toBe(true);
  expect(asksForDay({ state: 'ROASTING', batch: null, snapshot } as never, 0)).toBe(false);
  expect(asksForDay({ state: 'IDLE', batch: null, snapshot: { plan: { items: [], nextId: null }, day: { at: 1, operator: null } } as never }, 0)).toBe(false);
});
