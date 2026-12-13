import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NO_PIN, type PinState } from '../src/app/pinModel';
import { Connection, type SocketLike } from '../src/net/connection';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: Array<Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.readyState = 3;
  }
  // what the server does
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  say(message: object): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop(): void {
    this.readyState = 3;
    this.onclose?.();
  }
}

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] }));
afterEach(() => void vi.useRealTimers());

function make() {
  const sockets: FakeSocket[] = [];
  const seen: string[] = [];
  const pins: PinState[] = [];
  const connection = new Connection({
    open: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    notConnected: () => 'not connected',
    onServer: (m) => seen.push(m.type),
    onError: (message) => seen.push(`error:${message}`),
    onBridgeError: (message) => seen.push(`bridge:${message}`),
    onPin: (p) => pins.push(p),
    onOpen: () => seen.push('open'),
    onLost: (error) => seen.push(`lost:${error}`),
    onRefused: () => seen.push('refused'),
  });
  connection.start();
  const last = () => sockets.at(-1)!;
  return { connection, sockets, seen, pins, last };
}

const cmd = { cmd: 'drop' } as const;
const failed = { ok: false, code: 'INTERNAL', message: 'not connected' };

test('a lost link is tried again after 1 s, then 2 s, and from 1 s again once a snapshot arrives', () => {
  const m = make();
  m.last().open();
  m.last().drop();
  vi.advanceTimersByTime(999);
  expect(m.sockets).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(m.sockets).toHaveLength(2);
  m.last().open();
  m.last().drop();
  vi.advanceTimersByTime(1999);
  expect(m.sockets).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(m.sockets).toHaveLength(3);
  m.last().open();
  m.last().say({ type: 'snapshot', snapshot: {} });
  m.last().drop();
  vi.advanceTimersByTime(1000);
  expect(m.sockets).toHaveLength(4);
});

test('a socket the server never opened is reported and not tried again on its own', () => {
  const m = make();
  m.last().drop();
  vi.advanceTimersByTime(60_000);
  expect(m.seen).toEqual(['lost:null', 'refused']);
  expect(m.sockets).toHaveLength(1);
});

test('a socket that goes silent for 5 s is dropped', () => {
  const m = make();
  m.last().open();
  vi.advanceTimersByTime(4000);
  m.last().say({ type: 'tick' });
  vi.advanceTimersByTime(4000);
  expect(m.seen).toEqual(['open', 'tick']);
  vi.advanceTimersByTime(1000);
  expect(m.seen).toContain('lost:null');
});

test('the loss says what the web server said about roastd', () => {
  const m = make();
  m.last().open();
  m.last().say({ type: 'bridge_error', message: 'roastd is not running' });
  m.last().drop();
  expect(m.seen).toEqual(['open', 'bridge:roastd is not running', 'lost:roastd is not running']);
});

test('a command is answered by its result; one still waiting when the link drops fails, and nothing is queued', async () => {
  const m = make();
  await expect(m.connection.send(cmd)).resolves.toEqual(failed);
  m.last().open();
  const first = m.connection.send(cmd);
  const second = m.connection.send(cmd);
  m.last().say({ type: 'result', id: m.last().sent[0]!.id, ok: true, data: 7 });
  await expect(first).resolves.toEqual({ ok: true, value: 7 });
  m.last().drop();
  await expect(second).resolves.toEqual(failed);
  await expect(m.connection.send(cmd)).resolves.toEqual(failed);
  expect(m.sockets[0]!.sent).toHaveLength(2);
});

test('the PIN lock is open only while the bridge says so, and is already shut when a refused command is answered', async () => {
  const m = make();
  m.last().open();
  m.last().say({ type: 'bridge_status', pinSet: true, unlocked: true });
  expect(m.connection.pin).toEqual({ set: true, unlocked: true });
  const answer = m.connection.send(cmd).then(() => m.connection.pin.unlocked);
  m.last().say({ type: 'result', id: m.last().sent[0]!.id, ok: false, code: 'BAD_REQUEST', message: 'pin_required' });
  await expect(answer).resolves.toBe(false);
  m.last().say({ type: 'bridge_status', pinSet: true, unlocked: true });
  m.last().drop();
  expect(m.pins.at(-1)).toEqual(NO_PIN);
});

test('a stopped connection fails what is waiting, ignores late frames and does not come back', async () => {
  const m = make();
  const socket = m.last();
  socket.open();
  const waiting = m.connection.send(cmd);
  m.connection.stop();
  await expect(waiting).resolves.toEqual(failed);
  socket.say({ type: 'tick' });
  socket.drop();
  vi.advanceTimersByTime(60_000);
  expect(m.seen).toEqual(['open']);
  expect([m.sockets.length, socket.readyState]).toEqual([1, 3]);
});
