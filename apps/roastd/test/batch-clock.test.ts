import { expect, test } from 'vitest';
import { BatchClock } from '../src/batchClock.js';
import { FakeClock } from './helpers.js';

function make() {
  const wall = new FakeClock(1_000_000);
  const roasting = { value: false };
  const shifts: number[] = [];
  const clock = new BatchClock(wall, () => roasting.value, (ms) => shifts.push(ms));
  return { wall, roasting, shifts, clock };
}

test('between batches it is the wall clock, corrections included', async () => {
  const { wall, clock, shifts } = make();
  await wall.advance(5000);
  expect(clock.now()).toBe(1_005_000);
  wall.current += 3_600_000;
  expect(clock.now()).toBe(4_605_000);
  wall.current -= 7_200_000;
  expect(clock.now()).toBe(-2_595_000);
  expect(shifts).toEqual([3_600_000, -7_200_000]);
});

test('while a batch is roasting a correction does not move it, and time still runs', async () => {
  const { wall, roasting, clock, shifts } = make();
  expect(clock.now()).toBe(1_000_000);
  roasting.value = true;
  wall.current += 3_600_000;
  await wall.advance(20_000);
  expect(clock.now()).toBe(1_020_000);
  roasting.value = false;
  expect(clock.now()).toBe(4_620_000);
  expect(shifts).toEqual([3_600_000]);
});

test('a drift of a few milliseconds is not a correction', async () => {
  const { wall, clock, shifts } = make();
  wall.current += 20;
  expect(clock.now()).toBe(1_000_000);
  expect(shifts).toEqual([]);
});
