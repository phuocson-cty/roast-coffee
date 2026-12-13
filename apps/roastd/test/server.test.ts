import { createConnection, type Socket } from 'node:net';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { encode, LineDecoder, PROTOCOL_VERSION, RoastdClient, type ServerMessage } from '@roast/protocol';
import { loadConfig } from '../src/config.js';
import { Roastd } from '../src/daemon.js';
import { startServer, type ServerHandle } from '../src/server.js';
import { Store } from '../src/store.js';
import { FakeClock, ScriptedDriver, TEST_PROFILE, tempDir, testSocketPath } from './helpers.js';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function waitFor(pred: () => boolean, ms = 3000): Promise<void> {
  const until = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > until) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function setup(opts: { helloTimeoutMs?: number; maxBufferedBytes?: number } = {}) {
  const dir = tempDir('roastd-server-');
  const clock = new FakeClock(new Date(2026, 11, 7, 8, 0, 0).getTime());
  const config = loadConfig(join(dir, 'none.yaml'));
  config.paths.dataDir = dir;
  config.paths.logsDir = join(dir, 'roast-logs'); // never the real ~/roast-logs
  const store = Store.open(join(dir, 'roast.db'));
  const daemon = new Roastd({
    config, store, driver: new ScriptedDriver(clock), profile: TEST_PROFILE, clock,
    clockSynced: async () => true, requestExit: () => {}, log: () => {},
  });
  await daemon.start();
  const path = testSocketPath();
  const server: ServerHandle = await startServer(daemon, path, opts);
  cleanups.push(() => store.close(), () => daemon.stop(), () => server.close());
  return { clock, store, daemon, path, server };
}

async function client(path: string, operator?: string) {
  const c = await RoastdClient.connect(path, { client: 'test', user: 'roast', ...(operator ? { operator } : {}) });
  cleanups.push(() => c.close());
  return c;
}

function raw(path: string) {
  const socket: Socket = createConnection(path);
  const decoder = new LineDecoder(10_000_000);
  const msgs: ServerMessage[] = [];
  let closed = false;
  socket.on('data', (d) => msgs.push(...decoder.push(d).map((l) => JSON.parse(l) as ServerMessage)));
  socket.on('close', () => (closed = true));
  socket.on('error', () => {});
  cleanups.push(() => void socket.destroy());
  const hello = (v = PROTOCOL_VERSION) =>
    socket.write(encode({ type: 'hello', protocolVersion: v, client: 'raw', user: 'roast' }));
  return { socket, msgs, hello, isClosed: () => closed };
}

test('hello → welcome + snapshot; tick reaches the client', async () => {
  const { clock, path } = await setup();
  const c = await client(path);
  expect(c.snapshot.state).toBe('IDLE');
  const ticks: unknown[] = [];
  c.on('tick', (m) => ticks.push(m));
  await clock.advance(1000);
  await waitFor(() => ticks.length === 1);
  expect(ticks[0]).toMatchObject({ type: 'tick', state: 'IDLE', sample: { bt: 100, et: 130 } });
});

test('onAny receives every pushed message in order, including ones before registration', async () => {
  const { clock, path } = await setup();
  const other = await client(path, 'Minh');
  expect((await other.send({ cmd: 'start_batch', lot: 'A', weightKg: 15 })).ok).toBe(true);
  const c = await client(path);
  await clock.advance(1000);
  expect((await other.send({ cmd: 'mark', event: 'FC' })).ok).toBe(true);
  const types: string[] = [];
  c.onAny((m) => types.push(m.type));
  await waitFor(() => types.length >= 2);
  expect(types.slice(0, 2)).toEqual(['tick', 'event']);
  await clock.advance(1000);
  await waitFor(() => types.length >= 4);
  expect(types).toEqual(['tick', 'event', 'state', 'tick']);
});

test('concurrent drop from two clients records one DROP', async () => {
  const { clock, store, path } = await setup();
  const a = await client(path, 'Lan');
  const b = await client(path, 'Minh');
  const started = await a.send({ cmd: 'start_batch', lot: 'A', weightKg: 15 });
  expect(started.ok).toBe(true);
  await clock.advance(3000);
  const results = await Promise.all([a.send({ cmd: 'drop' }), b.send({ cmd: 'drop' })]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  const failed = results.find((r) => !r.ok);
  expect(failed && !failed.ok && failed.code).toBe('INVALID_STATE');
  const id = (started.ok && (started.value as { batchId: string }).batchId) as string;
  expect(store.getBatch(id)!.events.filter((e) => e.type === 'DROP')).toHaveLength(1);
});

test('event source is the operator name said at hello', async () => {
  const { store, path } = await setup();
  const c = await client(path, 'Lan');
  const started = await c.send({ cmd: 'start_batch', lot: 'A', weightKg: 15 });
  const id = (started.ok && (started.value as { batchId: string }).batchId) as string;
  expect(store.getBatch(id)!.meta.operator).toBe('Lan');
});

test('the reason of a refusal reaches the client', async () => {
  const { path } = await setup();
  const c = await client(path, 'Lan');
  expect(await c.send({ cmd: 'email', batchId: 'x', to: 'a@b.co' })).toMatchObject({ ok: false, reason: 'email_not_set_up' });
});

test('without an operator the Linux user is the source', async () => {
  const { store, path } = await setup();
  const c = await client(path);
  const started = await c.send({ cmd: 'start_batch', lot: 'A', weightKg: 15 });
  const id = (started.ok && (started.value as { batchId: string }).batchId) as string;
  expect(store.getBatch(id)!.meta.operator).toBe('roast');
});

test('rejects garbage without dropping the connection', async () => {
  const { path } = await setup();
  const r = raw(path);
  r.hello();
  await waitFor(() => r.msgs.some((m) => m.type === 'snapshot'));
  r.socket.write('nope\n');
  await waitFor(() => r.msgs.some((m) => m.type === 'error'));
  expect(r.msgs.find((m) => m.type === 'error')).toMatchObject({ code: 'BAD_REQUEST' });
  r.socket.write('{"type":"cmd","id":"9","body":{"cmd":"mark","event":"XX"}}\n');
  await waitFor(() => r.msgs.some((m) => m.type === 'result' && m.id === '9'));
  expect(r.msgs.find((m) => m.type === 'result' && m.id === '9')).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
  r.socket.write(encode({ type: 'cmd', id: '10', body: { cmd: 'list_batches' } }));
  await waitFor(() => r.msgs.some((m) => m.type === 'result' && m.id === '10'));
  expect(r.msgs.find((m) => m.type === 'result' && m.id === '10')).toMatchObject({ ok: true, data: [] });
  expect(r.isClosed()).toBe(false);
});

test('closes a client that never says hello', async () => {
  const { path } = await setup({ helloTimeoutMs: 200 });
  const r = raw(path);
  await waitFor(() => r.isClosed());
  expect(r.msgs).toEqual([{ type: 'error', code: 'HELLO_TIMEOUT', message: expect.any(String) }]);
});

test('closes a client sending an oversized line; other clients keep getting ticks', async () => {
  const { clock, path, server } = await setup();
  const good = await client(path);
  const ticks: unknown[] = [];
  good.on('tick', (m) => ticks.push(m));
  const r = raw(path);
  r.hello();
  await waitFor(() => r.msgs.some((m) => m.type === 'snapshot'));
  r.socket.write('x'.repeat(70_000));
  await waitFor(() => r.isClosed());
  expect(r.msgs.at(-1)).toMatchObject({ type: 'error', code: 'LINE_TOO_LONG' });
  await clock.advance(1000);
  await waitFor(() => ticks.length === 1);
  await waitFor(() => server.clientCount() === 1);
});

test('pushed snapshots reach hello-d clients and not clients that have not said hello', async () => {
  const { path } = await setup();
  const a = await client(path, 'Lan');
  const b = await client(path, 'Minh');
  const lurker = raw(path); // connected, never says hello
  const pushed: Array<{ state: string; locale: string; events: string[] }> = [];
  b.on('snapshot', (m: Extract<ServerMessage, { type: 'snapshot' }>) =>
    pushed.push({ state: m.snapshot.state, locale: m.snapshot.locale, events: m.snapshot.events.map((e) => e.type) }),
  );
  expect((await a.send({ cmd: 'start_batch', lot: 'A', weightKg: 15 })).ok).toBe(true);
  await waitFor(() => pushed.length === 1);
  expect(pushed[0]).toEqual({ state: 'ROASTING', locale: 'vi', events: ['CHARGE'] });
  expect(lurker.msgs).toEqual([]);
});

test('get_settings works over the socket; unknown patch fields are rejected with their path', async () => {
  const { path } = await setup();
  const c = await client(path);
  const got = await c.send({ cmd: 'get_settings' });
  expect(got.ok && got.value).toMatchObject({ locale: 'vi', roastery: null });
  const r = raw(path);
  r.hello();
  await waitFor(() => r.msgs.some((m) => m.type === 'snapshot'));
  r.socket.write('{"type":"cmd","id":"5","body":{"cmd":"update_settings","patch":{"roastery":{"name":"X","prefix":"X","colour":"red"}}}}\n');
  await waitFor(() => r.msgs.some((m) => m.type === 'result' && m.id === '5'));
  expect(r.msgs.find((m) => m.type === 'result' && m.id === '5')).toMatchObject({
    ok: false,
    code: 'BAD_REQUEST',
    message: expect.stringContaining('body.patch.roastery'),
  });
  // setup() builds a daemon without a config file, so a valid patch is refused as read-only
  const ro = await c.send({ cmd: 'update_settings', patch: { locale: 'en' } });
  expect(ro).toEqual({ ok: false, code: 'INTERNAL', message: 'settings are read-only', reason: 'settings_read_only' });
});

test('protocol version mismatch closes with PROTOCOL_VERSION', async () => {
  const { path } = await setup();
  const r = raw(path);
  r.hello(99);
  await waitFor(() => r.isClosed());
  expect(r.msgs).toEqual([{ type: 'error', code: 'PROTOCOL_VERSION', message: expect.any(String) }]);
  await expect(RoastdClient.connect(path, { client: 't', user: 'u' })).resolves.toBeDefined();
});

test('client disconnect mid-line leaves server healthy', async () => {
  const { path, server } = await setup();
  const r = raw(path);
  r.socket.write('{"type":"hel');
  r.socket.destroy();
  await waitFor(() => server.clientCount() === 0);
  const c = await client(path);
  expect((await c.send({ cmd: 'list_batches' })).ok).toBe(true);
});

test('RoastdClient.send rejects when the server goes away', async () => {
  const { path, server } = await setup();
  const c = await client(path);
  const closed = new Promise((r) => c.on('close', r));
  await server.close();
  await closed;
  await expect(c.send({ cmd: 'list_batches' })).rejects.toThrow();
});

test('a snapshot larger than the buffer cap still reaches the client', async () => {
  const { clock, path } = await setup({ maxBufferedBytes: 2000 });
  const a = await client(path);
  expect((await a.send({ cmd: 'start_batch', lot: 'A', weightKg: 15 })).ok).toBe(true);
  await clock.advance(120_000);
  const b = await client(path);
  expect(b.snapshot.samples.length).toBeGreaterThan(100);
  const ticks: unknown[] = [];
  b.on('tick', (m) => ticks.push(m));
  // First tick right away: snapshot bytes still flushing must not count against the broadcast cap.
  await clock.advance(1000);
  await waitFor(() => ticks.length >= 1);
});

test('a second server on the same socket refuses to start', async () => {
  const { daemon, path } = await setup();
  const c1 = await client(path);
  await expect(startServer(daemon, path)).rejects.toThrow(/already running/);
  // the first server is untouched: its socket still answers and an existing client still works
  expect((await c1.send({ cmd: 'list_batches', limit: 5 })).ok).toBe(true);
  const c2 = await client(path);
  expect(c2.snapshot.state).toBe('IDLE');
});

test('isRoastdRunning is true for a live server and false for a free path', async () => {
  const { isRoastdRunning } = await import('../src/server.js');
  const { path } = await setup();
  expect(await isRoastdRunning(path)).toBe(true);
  expect(await isRoastdRunning(testSocketPath())).toBe(false);
});
