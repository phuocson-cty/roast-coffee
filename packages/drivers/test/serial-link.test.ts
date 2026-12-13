import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SerialPortMock } from 'serialport';
import { openSerialLink, readRegisters, readRequest, type ModbusLink } from '@roast/drivers';
import { framed } from './fake-bus.js';

const PATH = '/dev/mock';
const SERIAL = { baudRate: 19200, parity: 'even', dataBits: 7, stopBits: 2 } as const;

/** The ports the link under test has made, to feed and to unplug them. */
let ports: SerialPortMock[] = [];
class Watched extends SerialPortMock {
  constructor(...args: ConstructorParameters<typeof SerialPortMock>) {
    super(...args);
    ports.push(this);
  }
}

let links: ModbusLink[] = [];
async function open(): Promise<ModbusLink> {
  const link = await openSerialLink(PATH, SERIAL, Watched);
  links.push(link);
  return link;
}

/** Bytes coming in on the wire. */
const emit = (hex: string) => ports.at(-1)!.port!.emitData(Buffer.from(hex, 'hex'));
const unplug = () => new Promise<void>((resolve) => ports.at(-1)!.close(() => resolve()));
const pause = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(() => {
  SerialPortMock.binding.reset();
  SerialPortMock.binding.createPort(PATH, { echo: false });
  ports = [];
});
afterEach(async () => {
  await Promise.all(links.splice(0).map((link) => link.close()));
});

test('opens at the profile settings', async () => {
  await open();
  expect(ports[0]!.isOpen).toBe(true);
  expect(ports[0]!.port!.openOptions).toMatchObject({ path: PATH, ...SERIAL });
});

test('write puts the frame on the line', async () => {
  const link = await open();
  await link.write(readRequest(3, 3, 0, 12));
  expect(ports[0]!.port!.lastWrite).toEqual(readRequest(3, 3, 0, 12));
});

test('receive returns the bytes that came in, and null after the wait', async () => {
  const link = await open();
  const waiting = link.receive(1000);
  emit('0103');
  expect((await waiting)!.toString('hex')).toBe('0103');

  // Bytes that arrive while nobody waits are kept, in order.
  emit('02');
  await pause();
  emit('00');
  await pause();
  expect((await link.receive(1000))!.toString('hex')).toBe('0200');
  expect(await link.receive(20)).toBeNull();
});

test('flush drops the bytes received so far', async () => {
  const link = await open();
  emit('0b8302');
  await pause();
  await link.flush();
  expect(await link.receive(20)).toBeNull();
});

test('a read goes out and its reply comes back', async () => {
  const link = await open();
  const read = readRegisters(link, { slave: 3, fc: 3, start: 0, count: 2 }, 1000);
  await vi.waitFor(() => expect(ports[0]!.port!.lastWrite).toBeTruthy());
  ports[0]!.port!.emitData(framed([3, 3, 4, 0, 26, 0, 230]));
  expect(await read).toEqual({ kind: 'ok', registers: [26, 230] });
});

test('after the port closes by itself, write and receive reject', async () => {
  const link = await open();
  const waiting = expect(link.receive(10_000)).rejects.toThrow('closed');
  await unplug();
  await waiting;
  await expect(link.write(readRequest(3, 3, 0, 1))).rejects.toThrow('closed');
  await expect(link.receive(20)).rejects.toThrow('closed');
  await expect(link.flush()).rejects.toThrow();
});

test('a port error fails the link instead of crashing the process', async () => {
  const link = await open();
  ports[0]!.emit('error', new Error('input/output error'));
  await expect(link.receive(20)).rejects.toThrow('input/output error');
  await expect(link.write(readRequest(3, 3, 0, 1))).rejects.toThrow('input/output error');
});

test('close is safe to call twice, and the port can be opened again', async () => {
  const link = await open();
  await link.close();
  await link.close();
  expect(ports[0]!.isOpen).toBe(false);
  await open();
  expect(ports[1]!.isOpen).toBe(true);
});

test('opening a missing path rejects', async () => {
  await expect(openSerialLink('/dev/nope', SERIAL, SerialPortMock)).rejects.toThrow(/does not exist/);
});

// The real binding: an error naming the path shows that the class loaded at the open is the real SerialPort.
test('without a Port argument the real serialport opens the path', async () => {
  await expect(openSerialLink('/dev/nope', SERIAL)).rejects.toThrow('/dev/nope');
});
