import { expect, test } from 'vitest';
import { addToPlan, nextOfPlan, planFor, returnToPlan, takeFromPlan, type Coffee, type Plan } from '../src/index.js';

const DAY = '2026-12-30';
const xo: Coffee = { lot: 'r xô cũ', species: 'robusta', weightKg: 30 };
const ara: Coffee = { lot: 'Cầu Đất', species: 'arabica', weightKg: 15 };
const plan = (): Plan => addToPlan(addToPlan(planFor(null, DAY), xo, 2, false, 'c1'), ara, 1, false, 'c2');
const left = (p: Plan): number[] => p.items.map((i) => i.left);

test('the plan is followed in order until nothing is left', () => {
  let p = plan();
  for (const [id, lot] of [['a', 'r xô cũ'], ['b', 'r xô cũ'], ['c', 'Cầu Đất']] as const) {
    const next = nextOfPlan(p)!;
    expect(next.lot).toBe(lot);
    p = takeFromPlan(p, id, next);
  }
  expect(nextOfPlan(p)).toBeNull();
  expect(p.items.map((i) => i.done)).toEqual([2, 1]);
});

test('a sudden order: one more batch, next, then the list goes on where it was', () => {
  let p = addToPlan(plan(), ara, 1, true, 'c3');
  expect(left(p)).toEqual([2, 2]); // on the line it already has
  expect(nextOfPlan(p)!.lot).toBe('Cầu Đất');
  p = takeFromPlan(p, 'a', ara);
  expect(nextOfPlan(p)!.lot).toBe('r xô cũ');
});

test('the same coffee in another weight is a line of its own', () => {
  expect(addToPlan(plan(), { ...ara, weightKg: 10 }, 1, false, 'c3').items).toHaveLength(3);
});

test('a batch that was not roasted goes back on its line, once', () => {
  const taken = takeFromPlan(plan(), 'a', xo);
  expect(left(taken)).toEqual([1, 1]);
  const back = returnToPlan(taken, 'a');
  expect(back.items).toEqual(plan().items);
  expect(returnToPlan(back, 'a')).toBe(back);
});

test('a coffee that is not on the plan leaves it alone', () => {
  const p = plan();
  expect(takeFromPlan(p, 'a', { lot: 'khác', species: null })).toBe(p);
});

test('the next day keeps what is still to roast', () => {
  const next = planFor(takeFromPlan(takeFromPlan(plan(), 'a', ara), 'b', xo), '2026-12-31');
  expect(next).toEqual({ day: '2026-12-31', nextId: null, taken: {}, items: [{ ...xo, id: 'c1', left: 1, done: 0 }] });
});
