import { afterEach, expect, test, vi } from 'vitest';
import {
  BUILTIN_MACHINES_DIR,
  createDriver,
  decodeValue,
  loadProfiles,
  ModbusRtuDriver,
  readRequest,
  type ModbusChannel,
  type ModbusProfile,
  type ModbusLink,
} from '@roast/drivers';
import { FakeBus, framed } from './fake-bus.js';

const BC30M1 = loadProfiles(BUILTIN_MACHINES_DIR).find((p) => p.id === 'bacco-bc30m1') as ModbusProfile;

/** The first 12 registers of a VX: value, targets, decimals, unit, outputs, ..., error bits. */
const vx = (pv: number, sv: number, err = 0) => [pv, sv, sv, 0, 0, 1000, 1000, 0, 1, 1, 1, err];
const idle = () => ({ 3: vx(26, 230), 4: vx(27, 0), 5: vx(28, 640) });
const READING = { bt: 26, et: 27, extra: { CT: 28 } };

/** The whole 12-register reply of a VX. */
const reply = (slave: number, registers: number[]) =>
  framed([slave, 3, 2 * registers.length, ...registers.flatMap((w) => [(w >> 8) & 0xff, w & 0xff])]);
/** The same reply with its address byte corrupted, as the other device on the real bus sends them. */
const corrupted = (slave: number, registers: number[]) => Buffer.concat([Buffer.from([0x0b]), reply(slave, registers).subarray(1)]);

async function setup(
  slaves: Record<number, number[]> = idle(),
  { profile = BC30M1, ...opts }: { profile?: ModbusProfile; requestTimeoutMs?: number; deadlineMs?: number } = {},
) {
  const bus = new FakeBus(slaves);
  const driver = new ModbusRtuDriver(async () => bus, { now: bus.now, ...opts });
  await driver.open(profile, '/dev/mock');
  return { driver, bus };
}

const asked = (bus: FakeBus) => bus.written.map((f) => f[0]);

/** A channel that names its registers itself, on slave 1. */
const channel = (name: string, register: number, extra: Partial<ModbusChannel> = {}): ModbusChannel => ({
  name,
  slave: 1,
  functionCode: 3,
  value: { register, type: 'int16', wordOrder: 'high-first' },
  scale: 1,
  invalidValues: [],
  chart: true,
  range: [-20, 1200],
  ...extra,
});
const custom = (...channels: ModbusChannel[]): ModbusProfile => ({ ...BC30M1, id: 'custom', channels });

/** `count` registers from 0, all 0 but those given. */
const table = (count: number, values: Record<number, number>) => {
  const registers = Array.from({ length: count }, () => 0);
  for (const [at, value] of Object.entries(values)) registers[Number(at)] = value;
  return registers;
};

afterEach(() => void vi.useRealTimers());

test('reads the three controllers', async () => {
  const { driver, bus } = await setup();
  expect(await driver.read()).toEqual(READING);
  expect(bus.written).toEqual([3, 4, 5].map((slave) => readRequest(slave, 3, 0, 12)));
  expect(bus.written.map((f) => [f[0], f[1]])).toEqual([[3, 3], [4, 3], [5, 3]]);
});

test('every byte ever written is a read request, even when replies are garbage', async () => {
  const { driver, bus } = await setup();
  const written = bus.written;
  await driver.read();
  bus.slaves.delete(4); // silent
  bus.script(3, Buffer.from('0103ffffffff', 'hex'));
  bus.script(3, Buffer.from('030600000001', 'hex')); // looks like a write to slave 3
  bus.script(5, framed([5, 0x83, 4])); // faulty
  await driver.read();
  bus.slaves.clear();
  await expect(driver.read()).rejects.toThrow('no controller answered');

  const inline = await setup({ 1: [5] }, { profile: custom(channel('BT', 0, { functionCode: 4 })) });
  await inline.driver.read();

  const frames = [...written, ...inline.bus.written];
  expect(frames.length).toBeGreaterThan(9);
  for (const f of frames) {
    expect([3, 4]).toContain(f[1]);
    expect(f[0]).toBeGreaterThan(0);
    expect(f.length).toBe(8);
    expect(f).toEqual(readRequest(f[0]!, f[1] as 3 | 4, f.readUInt16BE(2), f.readUInt16BE(4)));
  }
  expect(inline.bus.written[0]![1]).toBe(4);
});

test('a silent controller empties only its channel, and is not asked again', async () => {
  const { driver, bus } = await setup({ 3: vx(26, 230), 5: vx(28, 640) });
  expect(await driver.read()).toEqual({ bt: 26, et: null, extra: { CT: 28 } });
  expect(asked(bus)).toEqual([3, 4, 5]);
});

// An empty script is one request that gets no reply at all.
test('a controller that misses one request is asked again, after the others have had their turn', async () => {
  const { driver, bus } = await setup();
  await driver.read();
  bus.written.length = 0;
  bus.script(3);
  expect(await driver.read()).toEqual(READING);
  expect(asked(bus)).toEqual([3, 4, 5, 3]);
});

test('two corrupted replies from a controller that was answering get one more try at the end', async () => {
  const { driver, bus } = await setup();
  await driver.read();
  bus.written.length = 0;
  bus.script(4, corrupted(4, vx(27, 0)));
  bus.script(4, corrupted(4, vx(27, 0)));
  expect(await driver.read()).toEqual(READING);
  expect(asked(bus)).toEqual([3, 4, 4, 5, 4]);
});

test('a controller that stops answering costs one extra request, once', async () => {
  const { driver, bus } = await setup();
  await driver.read();
  bus.slaves.delete(3);
  bus.written.length = 0;
  expect(await driver.read()).toEqual({ ...READING, bt: null });
  expect(asked(bus)).toEqual([3, 4, 5, 3]);
  bus.written.length = 0;
  await driver.read();
  expect(asked(bus)).toEqual([3, 4, 5]);
  bus.slaves.set(3, vx(26, 230)); // back again: a later miss is retried again
  await driver.read();
  bus.written.length = 0;
  bus.script(3);
  expect(await driver.read()).toEqual(READING);
  expect(asked(bus)).toEqual([3, 4, 5, 3]);
});

// Unplugged or powered off mid-roast: the retries must not push the read past its deadline (the sampler waits 800 ms).
test('controllers that all stop answering at once still fail the read within the deadline', async () => {
  const { driver, bus } = await setup();
  await driver.read();
  bus.slaves.clear();
  const from = bus.now();
  await expect(driver.read()).rejects.toThrow('no controller answered');
  expect(bus.now() - from).toBeLessThanOrEqual(650);
});

test('reopening forgets who was answering', async () => {
  const { driver, bus } = await setup();
  await driver.read();
  await driver.open(BC30M1, '/dev/mock');
  bus.slaves.delete(3);
  bus.written.length = 0;
  await driver.read();
  expect(asked(bus)).toEqual([3, 4, 5]);
});

test('a broken sensor bit, an error reply and an out-of-range value are each null', async () => {
  const { driver, bus } = await setup({ 3: vx(26, 230, 1 << 7), 4: vx(27, 0), 5: vx(1500, 640) });
  bus.script(4, framed([4, 0x83, 2]));
  expect(await driver.read()).toEqual({ bt: null, et: null, extra: { CT: null } });
  expect(asked(bus)).toEqual([3, 4, 5]);
});

test('a status bit outside the fault mask keeps the reading', async () => {
  const { driver } = await setup({ 3: vx(26, 230, 1), 4: vx(27, 0, 1 << 8), 5: vx(28, 640) });
  expect(await driver.read()).toEqual(READING);
});

test('an invalid value, decimals outside 0..3 and a value that is not a number are null', async () => {
  const float = { value: { register: 2, type: 'float32', wordOrder: 'high-first' } } as const;
  const profile = custom(
    channel('BT', 0, { invalidValues: [32767], scale: 0.1 }),
    channel('ET', 1, { decimals: { register: 4, type: 'int16', wordOrder: 'high-first' } }),
    channel('F', 2, float),
  );
  // 0x7fc00000 is a float32 NaN.
  const { driver, bus } = await setup({ 1: [32767, 25, 0x7fc0, 0, 4] }, { profile });
  expect(await driver.read()).toEqual({ bt: null, et: null, extra: { F: null } });
  bus.slaves.set(1, [267, 25, 0x4348, 0, 0xffff]);
  expect(await driver.read()).toEqual({ bt: 26.7, et: null, extra: { F: 200 } });
});

test('applies the decimal places register', async () => {
  const slaves = idle();
  slaves[3][0] = 1874;
  slaves[3][3] = 1;
  slaves[4][0] = 0xfff6;
  const { driver } = await setup(slaves);
  expect(await driver.read()).toEqual({ bt: 187.4, et: -10, extra: { CT: 28 } });
});

test('without a decimals register the value is scaled and rounded to 2 decimals', async () => {
  const { driver } = await setup({ 1: [1874] }, { profile: custom(channel('BT', 0, { scale: 0.1234 })) });
  expect(await driver.read()).toEqual({ bt: 231.25, et: null });
});

test('one corrupted reply is retried', async () => {
  const { driver, bus } = await setup();
  bus.script(3, corrupted(3, vx(26, 230)));
  expect(await driver.read()).toEqual(READING);
  expect(asked(bus)).toEqual([3, 3, 4, 5]);
});

test('a reply that is corrupted again is not asked for a third time', async () => {
  const { driver, bus } = await setup();
  bus.script(3, corrupted(3, vx(26, 230)));
  bus.script(3, corrupted(3, vx(26, 230)));
  expect(await driver.read()).toEqual({ ...READING, bt: null });
  expect(asked(bus)).toEqual([3, 3, 4, 5]);
});

test('a bad reply longer than expected has ended before the retry is sent', async () => {
  const { driver, bus } = await setup();
  bus.script(3, corrupted(3, vx(26, 230)), { after: 4, bytes: Buffer.alloc(6, 0x55) }, { after: 4, bytes: Buffer.alloc(6, 0x55) });
  expect(await driver.read()).toEqual(READING);
  expect(bus.collisions).toBe(0);
});

test('a stray byte still on its way after a reply does not meet the next request', async () => {
  const { driver, bus } = await setup();
  bus.script(3, reply(3, vx(26, 230)), { after: 3, bytes: Buffer.from([0]) });
  expect(await driver.read()).toEqual(READING);
  expect(bus.collisions).toBe(0);
  expect(asked(bus)).toEqual([3, 4, 5]);
});

test('nothing is sent on a line that never goes quiet, and the deadline still holds', async () => {
  let time = 0;
  const written: Buffer[] = [];
  const chatter: ModbusLink = {
    flush: async () => {},
    write: async (frame) => void written.push(frame),
    receive: async (ms) => {
      time += Math.min(ms, 2);
      return Buffer.from([0x55]);
    },
    close: async () => {},
  };
  const driver = new ModbusRtuDriver(async () => chatter, { now: () => time });
  await driver.open(BC30M1, '/dev/mock');
  await expect(driver.read()).rejects.toThrow('no controller answered');
  expect(written).toEqual([]);
  expect(time).toBe(650);
});

test('three silent controllers throw within the deadline', async () => {
  const { driver, bus } = await setup({});
  await expect(driver.read()).rejects.toThrow('no controller answered');
  expect(bus.now()).toBeLessThanOrEqual(650);
  expect(asked(bus)).toEqual([3, 4, 5]);
});

test('two silent controllers still leave the third in time', async () => {
  const { driver, bus } = await setup({ 5: vx(28, 640) });
  expect(await driver.read()).toEqual({ bt: null, et: null, extra: { CT: 28 } });
  expect(bus.now()).toBeLessThanOrEqual(650);
});

test('after the deadline it stops asking and returns what it has', async () => {
  const { driver, bus } = await setup({ 3: vx(26, 230), 5: vx(28, 640) }, { deadlineMs: 100 });
  expect(await driver.read()).toEqual({ bt: 26, et: null, extra: { CT: null } });
  expect(asked(bus)).toEqual([3, 4]);
  expect(bus.now()).toBe(100);
});

test('no request is started with less time left than a reply takes, so what was read is kept', async () => {
  vi.useFakeTimers();
  const { driver, bus } = await setup(idle(), { deadlineMs: 140 });
  // With 54 ms replies and three quiet waits, 2 ms are left when the third controller's turn comes.
  bus.script(3, { after: 54, bytes: reply(3, vx(26, 230)) });
  bus.script(4, { after: 54, bytes: reply(4, vx(27, 0)) });
  const flush = bus.flush.bind(bus);
  bus.flush = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    await flush();
  };
  const read = expect(driver.read()).resolves.toEqual({ bt: 26, et: 27, extra: { CT: null } });
  await vi.advanceTimersByTimeAsync(100);
  await read;
  expect(asked(bus)).toEqual([3, 4]);
});

test('with a request timeout shorter than a reply, that much time left is enough to start one', async () => {
  const { driver } = await setup(idle(), { requestTimeoutMs: 20, deadlineMs: 50 });
  expect(await driver.read()).toEqual(READING);
});

test('error replies from every controller are answers, not a failed port', async () => {
  const { driver } = await setup({ 3: [], 4: [], 5: [] });
  expect(await driver.read()).toEqual({ bt: null, et: null, extra: { CT: null } });
});

test('a port that is gone throws', async () => {
  const { driver, bus } = await setup();
  bus.gone = true;
  await expect(driver.read()).rejects.toThrow('port gone');
});

test.each(['write', 'flush'] as const)('a link whose %s never settles fails the port within the deadline', async (op) => {
  vi.useFakeTimers();
  const buses = [new FakeBus(idle()), new FakeBus(idle())];
  const hung = vi.fn(() => new Promise<void>(() => {}));
  buses[0]![op] = hung;
  let opened = 0;
  const driver = new ModbusRtuDriver(async () => buses[opened++]!, { now: buses[0]!.now });
  await driver.open(BC30M1, '/dev/mock');

  const failed = expect(driver.read()).rejects.toThrow('not responding');
  await vi.advanceTimersByTimeAsync(650);
  await failed;
  // The call is still pending on that link, so nothing more goes to it until it is opened again.
  await expect(driver.read()).rejects.toThrow('not responding');
  expect(hung).toHaveBeenCalledTimes(1);

  await driver.open(BC30M1, '/dev/mock');
  expect(await driver.read()).toEqual(READING);
});

test('a write that hangs late in a read fails it at the deadline, not after', async () => {
  vi.useFakeTimers();
  const { driver, bus } = await setup(idle(), { deadlineMs: 100 });
  const write = bus.write.bind(bus);
  bus.write = (frame) => (frame[0] === 4 ? new Promise<void>(() => {}) : write(frame));
  let failure: unknown;
  void driver.read().catch((err: unknown) => (failure = err));
  // Two quiet waits take 20 ms of the deadline, so 80 ms are left when the hung write begins.
  await vi.advanceTimersByTimeAsync(80);
  expect(failure).toMatchObject({ message: expect.stringContaining('not responding') });
});

test('a write that settles after the deadline fails that read only', async () => {
  vi.useFakeTimers();
  const { driver, bus } = await setup(idle(), { deadlineMs: 100 });
  const close = vi.spyOn(bus, 'close');
  const write = bus.write.bind(bus);
  let slow = true;
  bus.write = async (frame) => {
    if (slow) {
      slow = false;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    await write(frame);
  };
  const failed = expect(driver.read()).rejects.toThrow('not responding');
  await vi.advanceTimersByTimeAsync(90);
  await failed;
  await vi.advanceTimersByTimeAsync(60); // the write goes through, and its reply is waiting on the line
  expect(await driver.read()).toEqual(READING);
  expect(close).not.toHaveBeenCalled();
});

test('open uses the profile settings and closes the link it had; close is safe twice', async () => {
  const links = [new FakeBus(idle()), new FakeBus(idle())];
  const closes = links.map((bus) => vi.spyOn(bus, 'close'));
  const openLink = vi.fn(async () => links[openLink.mock.calls.length - 1]!);
  const driver = new ModbusRtuDriver(openLink);
  await expect(driver.read()).rejects.toThrow('not open');
  await driver.open(BC30M1, '/dev/one');
  await driver.open(BC30M1, '/dev/two');
  expect(openLink.mock.calls).toEqual([['/dev/one', BC30M1.serial], ['/dev/two', BC30M1.serial]]);
  expect(closes.map((c) => c.mock.calls.length)).toEqual([1, 0]);
  await driver.close();
  await driver.close();
  expect(closes.map((c) => c.mock.calls.length)).toEqual([1, 1]);
  await expect(driver.read()).rejects.toThrow('not open');
});

test('a link that opens after close() was called is closed, not used', async () => {
  const bus = new FakeBus(idle());
  const close = vi.spyOn(bus, 'close');
  let arrive!: (link: ModbusLink) => void;
  const driver = new ModbusRtuDriver(() => new Promise((resolve) => (arrive = resolve)));
  const opening = driver.open(BC30M1, '/dev/mock');
  await vi.waitFor(() => expect(arrive).toBeDefined());
  await driver.close();
  arrive(bus);
  await opening;
  expect(close).toHaveBeenCalledTimes(1);
  await expect(driver.read()).rejects.toThrow('not open');
});

test('open refuses a profile without serial settings', async () => {
  const driver = new ModbusRtuDriver(async () => new FakeBus());
  const { serial: _serial, ...bare } = BC30M1;
  await expect(driver.open(bare, '/dev/mock')).rejects.toThrow('serial settings');
});

test('registers further apart than 125 are read in separate blocks', async () => {
  const profile = custom(channel('BT', 0), channel('ET', 300));
  const { driver, bus } = await setup({ 1: table(301, { 0: 21, 300: 22 }) }, { profile });
  expect(await driver.read()).toEqual({ bt: 21, et: 22 });
  expect(bus.written).toEqual([readRequest(1, 3, 0, 1), readRequest(1, 3, 300, 1)]);
});

test('a block holds up to 125 registers and never half of a 32-bit value', async () => {
  const wide = { value: { register: 124, type: 'int32', wordOrder: 'high-first' } } as const;
  const profile = custom(channel('BT', 0), channel('ET', 124, wide));
  const { driver, bus } = await setup({ 1: table(126, { 0: 21, 125: 22 }) }, { profile });
  expect(await driver.read()).toEqual({ bt: 21, et: 22 });
  expect(bus.written).toEqual([readRequest(1, 3, 0, 1), readRequest(1, 3, 124, 2)]);

  const full = await setup({ 1: table(125, { 0: 21, 124: 22 }) }, { profile: custom(channel('BT', 0), channel('ET', 124)) });
  expect(await full.driver.read()).toEqual({ bt: 21, et: 22 });
  expect(full.bus.written).toEqual([readRequest(1, 3, 0, 125)]);
});

test('channels on one slave with different function codes are read apart', async () => {
  const profile = custom(channel('BT', 0), channel('ET', 1, { functionCode: 4 }));
  const { driver, bus } = await setup({ 1: [21, 22] }, { profile });
  expect(await driver.read()).toEqual({ bt: 21, et: 22 });
  expect(bus.written).toEqual([readRequest(1, 3, 0, 1), readRequest(1, 4, 1, 1)]);
});

test('decodeValue reads every data type', () => {
  expect(decodeValue([0xfff6], 'int16', 'high-first')).toBe(-10);
  expect(decodeValue([0xfff6], 'uint16', 'high-first')).toBe(65526);
  expect(decodeValue([0x0001, 0x0002], 'uint32', 'high-first')).toBe(65538);
  expect(decodeValue([0x0002, 0x0001], 'uint32', 'low-first')).toBe(65538);
  expect(decodeValue([0xffff, 0xfffe], 'int32', 'high-first')).toBe(-2);
  expect(decodeValue([0x4348, 0x0000], 'float32', 'high-first')).toBe(200);
});

test('createDriver knows modbus-rtu', () => expect(createDriver('modbus-rtu').kind).toBe('modbus-rtu'));
