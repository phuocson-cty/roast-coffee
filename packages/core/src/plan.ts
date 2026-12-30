import type { Species } from './types.js';

/** What a batch is made of, as the operator names it. */
export interface Coffee {
  lot: string;
  species: Species | null;
  weightKg: number;
}

/** One coffee of the day's plan: `left` batches still to roast, `done` already started. */
export interface PlanItem extends Coffee {
  id: string;
  left: number;
  done: number;
}

/**
 * The coffees to roast on `day` (local, `2026-12-30`), in order. A help and never a lock: anything may be roasted whatever it
 * says. Every function here answers with a new plan.
 */
export interface Plan {
  day: string;
  items: PlanItem[];
  /** The one chosen to go next, out of turn; null: the first with batches left. */
  nextId: string | null;
  /** The item each batch of the day came from. */
  taken: Record<string, string>;
}

const sameCoffee = (a: Pick<Coffee, 'lot' | 'species'>, b: Pick<Coffee, 'lot' | 'species'>): boolean =>
  a.species === b.species && a.lot.trim().toLocaleLowerCase() === b.lot.trim().toLocaleLowerCase();

/** The plan as it stands on `day`: what an earlier day left over is still to roast, and its count starts again. */
export function planFor(plan: Plan | null | undefined, day: string): Plan {
  if (plan?.day === day) return plan;
  const items = (plan?.items ?? []).filter((i) => i.left > 0).map((i) => ({ ...i, done: 0 }));
  return { day, items, nextId: items.some((i) => i.id === plan?.nextId) ? plan!.nextId : null, taken: {} };
}

/** What the next batch is, or null when nothing is left. */
export function nextOfPlan(plan: Plan): PlanItem | null {
  return plan.items.find((i) => i.id === plan.nextId && i.left > 0) ?? plan.items.find((i) => i.left > 0) ?? null;
}

/** Adds `count` batches: to the line with this coffee and weight, or on a new line (`id`) at the end. `next`: roast it next. */
export function addToPlan(plan: Plan, coffee: Coffee, count: number, next: boolean, id: string): Plan {
  const same = plan.items.find((i) => sameCoffee(i, coffee) && i.weightKg === coffee.weightKg);
  const items = same
    ? plan.items.map((i) => (i === same ? { ...i, left: i.left + count } : i))
    : [...plan.items, { id, lot: coffee.lot, species: coffee.species, weightKg: coffee.weightKg, left: count, done: 0 }];
  return { ...plan, items, nextId: next ? (same?.id ?? id) : plan.nextId };
}

export function changePlanItem(plan: Plan, id: string, change: { left?: number; weightKg?: number }): Plan {
  return { ...plan, items: plan.items.map((i) => (i.id === id ? { ...i, ...change } : i)) };
}

export function removeFromPlan(plan: Plan, id: string): Plan {
  return {
    ...plan,
    items: plan.items.filter((i) => i.id !== id),
    nextId: plan.nextId === id ? null : plan.nextId,
    taken: Object.fromEntries(Object.entries(plan.taken).filter(([, item]) => item !== id)),
  };
}

/** `batchId` is being roasted: takes it off the line with this coffee, the next one before any other. Not on the plan: no change. */
export function takeFromPlan(plan: Plan, batchId: string, coffee: Pick<Coffee, 'lot' | 'species'>): Plan {
  const next = nextOfPlan(plan);
  const item = next && sameCoffee(next, coffee) ? next : plan.items.find((i) => i.left > 0 && sameCoffee(i, coffee));
  if (!item) return plan;
  return {
    ...plan,
    items: plan.items.map((i) => (i === item ? { ...i, left: i.left - 1, done: i.done + 1 } : i)),
    nextId: plan.nextId === item.id ? null : plan.nextId,
    taken: { ...plan.taken, [batchId]: item.id },
  };
}

/** `batchId` was not roasted after all (cancelled, taken back or really another coffee): its line gets it back. */
export function returnToPlan(plan: Plan, batchId: string): Plan {
  const id = plan.taken[batchId];
  if (id === undefined) return plan;
  const { [batchId]: _, ...taken } = plan.taken;
  return { ...plan, taken, items: plan.items.map((i) => (i.id === id ? { ...i, left: i.left + 1, done: Math.max(0, i.done - 1) } : i)) };
}
