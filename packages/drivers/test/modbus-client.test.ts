import { expect, test, vi } from 'vitest';
import { readRegisters, readRequest, type ModbusLink } from '@roast/drivers';
import { FakeBus } from './fake-bus.js';

const hex = (s: string) => Buffer.from(s.replace(/ /g, ''), 'hex');
const SLAVE3 = hex('03 03 14 00 1a 00 e6 00 e6 00 00 00 00 03 e8 03 e8 00 00 00 01 00 01 4f 09');
const SLAVE3_REGISTERS = [26, 230, 230, 0, 0, 1000, 1000, 0, 1, 1];
const TEN = { slave: 3, fc: 3, start: 0, count: 10 } as const;

test('reads a register block', async () => {
  const bus = new FakeBus({ 3: [26, 230] });
  expect(await readRegisters(bus, { slave: 3, fc: 3, start: 0, count: 2 }, 150, bus.now)).toEqual({ kind: 'ok', registers: [26, 230] });
  expect(bus.flushes).toBe(1);
  expect(bus.written).toEqual([readRequest(3, 3, 0, 2)]);
  expect(bus.now()).toBe(0);
});

test('discards what was received before the request', async () => {
  const bus = new FakeBus({ 3: [26, 230] });
  bus.arrive(hex('0b 83 02'));
  expect(await readRegisters(bus, { slave: 3, fc: 3, start: 0, count: 2 }, 150, bus.now)).toEqual({ kind: 'ok', registers: [26, 230] });
});

test('a reply split across chunks is joined', async () => {
  const bus = new FakeBus();
  bus.script(3, SLAVE3.subarray(0, 1), SLAVE3.subarray(1, 12), SLAVE3.subarray(12));
  expect(await readRegisters(bus, TEN, 150, bus.now)).toEqual({ kind: 'ok', registers: SLAVE3_REGISTERS });
  expect(bus.written).toHaveLength(1);
});

test('an error reply is returned with its code', async () => {
  const bus = new FakeBus({ 3: [26] });
  expect(await readRegisters(bus, TEN, 150, bus.now)).toEqual({ kind: 'exception', code: 2 });
  expect(bus.now()).toBe(0);
});

test('no byte at all is silent, bytes without a reply are invalid', async () => {
  const bus = new FakeBus();
  const req = { slave: 1, fc: 3, start: 0, count: 10 } as const;
  expect(await readRegisters(bus, req, 150, bus.now)).toEqual({ kind: 'silent' });
  expect(bus.now()).toBe(150);
  bus.script(1, hex('0b 83 02 c0 f1'));
  expect(await readRegisters(bus, req, 150, bus.now)).toEqual({ kind: 'invalid' });
  expect(bus.now()).toBe(300);
  expect(bus.written).toHaveLength(2);
});

test('part of a reply is invalid after the timeout', async () => {
  const bus = new FakeBus();
  bus.script(3, SLAVE3.subarray(0, 8));
  expect(await readRegisters(bus, TEN, 150, bus.now)).toEqual({ kind: 'invalid' });
  expect(bus.now()).toBe(150);
});

test('a bad reply is not given up on while it may still be arriving', async () => {
  // Wrong from the first byte, but the rest is on its way: asking again now would collide with it.
  const bus = new FakeBus();
  const bad = Buffer.concat([hex('0b'), SLAVE3.subarray(1)]);
  bus.script(3, bad.subarray(0, 1), bad.subarray(1));
  expect(await readRegisters(bus, TEN, 150, bus.now)).toEqual({ kind: 'invalid' });
  expect(await bus.receive(0)).toBeNull();
  // All of it has arrived, so there is nothing left to wait for.
  expect(bus.now()).toBe(0);
});

test('the timeout covers the whole reply, however the bytes trickle in', async () => {
  let time = 0;
  const waits: number[] = [];
  const chatter: ModbusLink = {
    flush: async () => {},
    write: async () => {},
    receive: async (ms) => {
      waits.push(ms);
      time += 40;
      return hex('03');
    },
    close: async () => {},
  };
  expect(await readRegisters(chatter, TEN, 150, () => time)).toEqual({ kind: 'invalid' });
  expect(waits).toEqual([150, 110, 70, 30]);
});

test('the default clock is not the wall clock, which NTP steps', async () => {
  let wall = 0;
  const stepped = vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
  try {
    const bus = new FakeBus();
    bus.script(3, SLAVE3.subarray(0, 1), SLAVE3.subarray(1));
    expect(await readRegisters(bus, TEN, 150)).toEqual({ kind: 'ok', registers: SLAVE3_REGISTERS });
  } finally {
    stepped.mockRestore();
  }
});

test('a port that is gone rejects', async () => {
  const bus = new FakeBus({ 3: [26] });
  bus.gone = true;
  await expect(readRegisters(bus, { slave: 3, fc: 3, start: 0, count: 1 }, 150, bus.now)).rejects.toThrow('port gone');

  const unplugged = new FakeBus({ 3: [26] });
  const write = unplugged.write.bind(unplugged);
  unplugged.write = async (frame) => {
    await write(frame);
    unplugged.gone = true;
  };
  await expect(readRegisters(unplugged, { slave: 3, fc: 3, start: 0, count: 1 }, 150, unplugged.now)).rejects.toThrow('port gone');
});

test('a request that is not a read never reaches the port', async () => {
  const bus = new FakeBus({ 3: [26] });
  for (const req of [{ slave: 3, fc: 6 as 3, start: 0, count: 1 }, { slave: 0, fc: 3 as const, start: 0, count: 1 }]) {
    await expect(readRegisters(bus, req, 150, bus.now)).rejects.toThrow(RangeError);
  }
  expect(bus.written).toEqual([]);
  expect(bus.flushes).toBe(0);
});
