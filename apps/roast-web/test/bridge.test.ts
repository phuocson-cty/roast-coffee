import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import type { WebConfig } from '../src/config.js';
import { startServer } from '../src/server.js';
import { startFakeRoastd, type FakeRoastd } from './fakeRoastd.js';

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

const NO_SOCKET = `${process.platform === 'win32' ? '\\\\.\\pipe\\' : '/tmp/'}roast-web-no-such-socket-${process.pid}`;

async function setup(withFake = true, allowedHosts: string[] = [], maxClients?: number, pingMs?: number) {
  const pinDir = mkdtempSync(join(tmpdir(), 'roast-web-bridge-'));
  cleanups.push(() => rmSync(pinDir, { recursive: true, force: true }));
  const fake = withFake ? await startFakeRoastd() : null;
  const cfg: WebConfig = {
    host: '127.0.0.1',
    port: 0,
    socketPath: fake?.path ?? NO_SOCKET,
    staticDir: process.cwd(),
    allowedHosts,
    pinFile: join(pinDir, 'pin.json'),
    voicesDir: join(pinDir, 'voices'),
    voicesUrl: 'http://127.0.0.1:9',
    maxClients,
    pingMs,
  };
  const server = await startServer(cfg, undefined);
  cleanups.push(async () => {
    await server.close();
    await fake?.stop();
  });
  return { fake: fake as FakeRoastd, port: server.port };
}

/** A ws client that records every message from the moment it is created. */
function open(url: string, headers?: Record<string, string>) {
  const ws = new WebSocket(url, { headers });
  const msgs: Array<Record<string, any>> = [];
  let closeCode: number | null = null;
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
  ws.on('close', (code) => (closeCode = code));
  ws.on('error', () => {});
  cleanups.push(() => ws.terminate());
  return { ws, msgs, closeCode: () => closeCode };
}

test('snapshot comes first, then pushed messages in order', async () => {
  const { fake, port } = await setup();
  const c = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => c.msgs.length >= 1);
  const tick = { type: 'tick', state: 'IDLE', phase: 'IDLE', dtr: null, sample: { t: 1, bt: 100, et: 130 } } as never;
  const event = { type: 'event', event: { type: 'TP', t: 5, bt: 90 }, replaced: null } as never;
  fake.push(tick);
  fake.push(event);
  await waitFor(() => c.msgs.length >= 4);
  expect(c.msgs.map((m) => m.type)).toEqual(['snapshot', 'bridge_status', 'tick', 'event']);
  expect(c.msgs[0]?.snapshot.locale).toBe('vi');
});

test('a command is answered under the browser id', async () => {
  const { fake, port } = await setup();
  fake.reply(() => ({ ok: true, data: { x: 1 } }));
  const c = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => c.msgs.length >= 1);
  c.ws.send(JSON.stringify({ type: 'cmd', id: 'c1', body: { cmd: 'mark', event: 'TP' } }));
  await waitFor(() => c.msgs.some((m) => m.type === 'result'));
  expect(c.msgs.find((m) => m.type === 'result')).toEqual({ type: 'result', id: 'c1', ok: true, data: { x: 1 } });
  expect(fake.cmds).toEqual([{ cmd: 'mark', event: 'TP' }]);
});

test('a refusal passes its code through', async () => {
  const { fake, port } = await setup();
  fake.reply(() => ({ ok: false, code: 'INVALID_STATE', message: 'not roasting' }));
  const c = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => c.msgs.length >= 1);
  c.ws.send(JSON.stringify({ type: 'cmd', id: 'c1', body: { cmd: 'drop' } }));
  await waitFor(() => c.msgs.some((m) => m.type === 'result'));
  expect(c.msgs.find((m) => m.type === 'result')).toEqual({
    type: 'result',
    id: 'c1',
    ok: false,
    code: 'INVALID_STATE',
    message: 'not roasting',
  });
});

test('a bad message gets BAD_REQUEST and the connection survives', async () => {
  const { fake, port } = await setup();
  const c = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => c.msgs.length >= 1);
  c.ws.send(JSON.stringify({ type: 'cmd', id: 'c2', body: { cmd: 'nope' } }));
  await waitFor(() => c.msgs.some((m) => m.type === 'result' && m.id === 'c2'));
  expect(c.msgs.find((m) => m.id === 'c2')).toMatchObject({ type: 'result', id: 'c2', ok: false, code: 'BAD_REQUEST' });

  c.ws.send('not json');
  await waitFor(() => c.msgs.some((m) => m.type === 'error'));
  expect(c.msgs.find((m) => m.type === 'error')).toMatchObject({ type: 'error', code: 'BAD_REQUEST' });

  c.ws.send(JSON.stringify({ type: 'cmd', id: 'c3', body: { cmd: 'drop' } }));
  await waitFor(() => c.msgs.some((m) => m.id === 'c3'));
  expect(c.msgs.find((m) => m.id === 'c3')).toMatchObject({ type: 'result', id: 'c3', ok: true });
  expect(fake.connections()).toBe(1);
});

test('operator query is passed on only when sane', async () => {
  const { fake, port } = await setup();
  const hello = async (query: string) => {
    const before = fake.hellos.length;
    const c = open(`ws://127.0.0.1:${port}/ws${query}`);
    await waitFor(() => fake.hellos.length > before && c.msgs.length >= 1);
    return fake.hellos[before]!;
  };
  expect(await hello('?operator=An')).toMatchObject({ client: 'roast-web', user: 'web', operator: 'An' });
  expect(await hello('?operator=')).not.toHaveProperty('operator');
  expect(await hello(`?operator=${'x'.repeat(200)}`)).not.toHaveProperty('operator');
  expect(await hello('?operator=A%00B')).not.toHaveProperty('operator');
  expect(await hello('')).not.toHaveProperty('operator');
});

test('roastd down gives bridge_error and close 1011', async () => {
  const { port } = await setup(false);
  const c = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => c.closeCode() !== null);
  expect(c.msgs).toHaveLength(1);
  expect(c.msgs[0]).toMatchObject({ type: 'bridge_error' });
  expect(c.msgs[0]!.message).toMatch(/roastd is not running/);
  expect(c.closeCode()).toBe(1011);
});

test('roastd closing closes the browser socket (1011) and the browser leaving closes the roastd link', async () => {
  const { fake, port } = await setup();
  const a = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => a.msgs.length >= 1);
  fake.dropAll();
  await waitFor(() => a.closeCode() !== null);
  expect(a.closeCode()).toBe(1011);

  const b = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => b.msgs.length >= 1);
  expect(fake.connections()).toBe(1);
  b.ws.close();
  await waitFor(() => fake.connections() === 0);
});

test('a cross-site Origin is refused', async () => {
  const { fake, port } = await setup();
  const status = await new Promise<number>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Origin: 'http://evil.example' } });
    ws.on('unexpected-response', (_req, res) => {
      resolve(res.statusCode ?? 0);
      res.resume();
      ws.terminate();
    });
    ws.on('open', () => {
      ws.terminate();
      reject(new Error('connected'));
    });
    ws.on('error', reject);
  });
  expect(status).toBe(403);
  expect(fake.hellos).toHaveLength(0);

  const same = open(`ws://127.0.0.1:${port}/ws`, { Origin: `http://127.0.0.1:${port}` });
  await waitFor(() => same.msgs.length >= 1);
  const none = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => none.msgs.length >= 1);
});

test('a payload over 64 KiB closes with 1009', async () => {
  const { port } = await setup();
  const c = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => c.msgs.length >= 1);
  c.ws.send('x'.repeat(70_000));
  await waitFor(() => c.closeCode() !== null);
  expect(c.closeCode()).toBe(1009);
});

test('GET /api/health returns {"ok":true}', async () => {
  const { port } = await setup(false);
  const res = await fetch(`http://127.0.0.1:${port}/api/health`);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toMatch(/application\/json/);
  expect(await res.text()).toBe('{"ok":true}');
});

/** The status of a refused upgrade, or 101 when the socket opened. */
function upgradeStatus(port: number, headers: Record<string, string>): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    ws.on('unexpected-response', (_req, res) => {
      resolve(res.statusCode ?? 0);
      res.resume();
      ws.terminate();
    });
    ws.on('open', () => {
      ws.terminate();
      resolve(101);
    });
    ws.on('error', reject);
  });
}

test('a rebound domain (Origin and Host both a foreign name) is refused', async () => {
  const { fake, port } = await setup();
  const status = await upgradeStatus(port, { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` });
  expect(status).toBe(403);
  expect(fake.hellos).toHaveLength(0);
});

test('a Host of an IP, localhost, a .local name, an IPv6 literal or this machine is accepted', async () => {
  const { port } = await setup();
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `raspberrypi.local:${port}`, `[::1]:${port}`, `${hostname()}:${port}`]) {
    expect(await upgradeStatus(port, { Host: host, Origin: `http://${host}` }), host).toBe(101);
  }
});

test('a name in ROAST_WEB_ALLOWED_HOSTS is accepted', async () => {
  const { port } = await setup(true, ['roaster.example.com']);
  expect(await upgradeStatus(port, { Host: `roaster.example.com:${port}`, Origin: `http://roaster.example.com:${port}` })).toBe(101);
  expect(await upgradeStatus(port, { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` })).toBe(403);
});

test('a request with no Host header is refused', async () => {
  const { port } = await setup();
  const raw = await new Promise<string>((resolve, reject) => {
    const sock = connect(port, '127.0.0.1', () => {
      sock.write('GET /ws HTTP/1.0\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
    });
    let got = '';
    sock.on('data', (d) => (got += d.toString()));
    sock.on('close', () => resolve(got));
    sock.on('error', reject);
  });
  expect(raw).toMatch(/^HTTP\/1\.1 403 /);
});

test('read-only commands are forwarded without a PIN', async () => {
  const { fake, port } = await setup();
  const c = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => c.msgs.length >= 1);
  c.ws.send(JSON.stringify({ type: 'cmd', id: 'm1', body: { cmd: 'list_batches' } }));
  await waitFor(() => c.msgs.some((m) => m.id === 'm1'));
  expect(c.msgs.find((m) => m.id === 'm1')).toMatchObject({ type: 'result', ok: true });
  expect(fake.cmds).toEqual([{ cmd: 'list_batches' }]);
});

/** Sends a frame and resolves with the result carrying its id. */
async function ask(c: ReturnType<typeof open>, frame: Record<string, unknown>): Promise<Record<string, any>> {
  c.ws.send(JSON.stringify(frame));
  await waitFor(() => c.msgs.some((m) => m.type === 'result' && m.id === frame.id));
  return c.msgs.find((m) => m.type === 'result' && m.id === frame.id)!;
}

const EMAIL = { cmd: 'email', batchId: 'b1', to: 'a@b.co' };
const TEST_EMAIL = { cmd: 'test_email', to: 'a@b.co' };

/** Opens a socket and waits for the snapshot and the bridge_status behind it. */
async function connectOne(port: number) {
  const c = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => c.msgs.length >= 2);
  return c;
}

test('bridge_status follows the snapshot: no PIN set, locked', async () => {
  const { port } = await setup();
  const c = await connectOne(port);
  expect(c.msgs.map((m) => m.type)).toEqual(['snapshot', 'bridge_status']);
  expect(c.msgs[1]).toEqual({ type: 'bridge_status', pinSet: false, unlocked: false });
});

test('a locked connection gets pin_required for email and test_email, and roastd sees nothing', async () => {
  const { fake, port } = await setup();
  const c = await connectOne(port);
  for (const [id, body] of [['e1', EMAIL], ['e2', TEST_EMAIL]] as const) {
    expect(await ask(c, { type: 'cmd', id, body })).toEqual({
      type: 'result',
      id,
      ok: false,
      code: 'BAD_REQUEST',
      message: 'pin_required',
    });
  }
  expect(fake.cmds).toEqual([]);
});

test('set_pin on a fresh store sets the PIN and unlocks the connection', async () => {
  const { fake, port } = await setup();
  const c = await connectOne(port);
  expect(await ask(c, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' })).toEqual({
    type: 'result',
    id: 'p1',
    ok: true,
    data: { pinSet: true, unlocked: true },
  });
  expect(c.msgs.at(-1)).toEqual({ type: 'bridge_status', pinSet: true, unlocked: true });
  await ask(c, { type: 'cmd', id: 'e1', body: EMAIL });
  expect(fake.cmds).toEqual([EMAIL]);
});

test('unlock with the right PIN forwards email and test_email, a wrong PIN stays locked', async () => {
  const { fake, port } = await setup();
  const a = await connectOne(port);
  await ask(a, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' });
  const c = await connectOne(port);
  expect(c.msgs[1]).toEqual({ type: 'bridge_status', pinSet: true, unlocked: false });

  expect(await ask(c, { type: 'bridge', id: 'u1', op: 'unlock', pin: '9999' })).toEqual({
    type: 'result',
    id: 'u1',
    ok: false,
    code: 'BAD_REQUEST',
    message: 'wrong_pin',
  });
  expect((await ask(c, { type: 'cmd', id: 'e0', body: EMAIL })).message).toBe('pin_required');

  expect(await ask(c, { type: 'bridge', id: 'u2', op: 'unlock', pin: '1234' })).toEqual({
    type: 'result',
    id: 'u2',
    ok: true,
    data: { pinSet: true, unlocked: true },
  });
  expect(c.msgs.at(-1)).toEqual({ type: 'bridge_status', pinSet: true, unlocked: true });
  expect((await ask(c, { type: 'cmd', id: 'e1', body: EMAIL })).ok).toBe(true);
  expect((await ask(c, { type: 'cmd', id: 'e2', body: TEST_EMAIL })).ok).toBe(true);
  expect(fake.cmds).toEqual([EMAIL, TEST_EMAIL]);
});

test('lock locks the connection again', async () => {
  const { fake, port } = await setup();
  const c = await connectOne(port);
  await ask(c, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' });
  expect(await ask(c, { type: 'bridge', id: 'l1', op: 'lock' })).toEqual({
    type: 'result',
    id: 'l1',
    ok: true,
    data: { pinSet: true, unlocked: false },
  });
  expect(c.msgs.at(-1)).toEqual({ type: 'bridge_status', pinSet: true, unlocked: false });
  expect((await ask(c, { type: 'cmd', id: 'e1', body: TEST_EMAIL })).message).toBe('pin_required');
  expect(fake.cmds).toEqual([]);
});

test('a second connection is not unlocked by the first', async () => {
  const { fake, port } = await setup();
  const a = await connectOne(port);
  await ask(a, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' });
  const b = await connectOne(port);
  expect((await ask(b, { type: 'cmd', id: 'e1', body: EMAIL })).message).toBe('pin_required');
  expect(fake.cmds).toEqual([]);
});

test('changing the PIN needs the current one', async () => {
  const { port } = await setup();
  const c = await connectOne(port);
  await ask(c, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' });
  expect((await ask(c, { type: 'bridge', id: 'p2', op: 'set_pin', pin: '5678' })).message).toBe('already_set');
  expect((await ask(c, { type: 'bridge', id: 'p3', op: 'set_pin', pin: '56', current: '1234' })).message).toBe('invalid_pin');
  expect((await ask(c, { type: 'bridge', id: 'p4', op: 'set_pin', pin: '5678', current: '1234' })).ok).toBe(true);
  const d = await connectOne(port);
  expect((await ask(d, { type: 'bridge', id: 'u1', op: 'unlock', pin: '1234' })).message).toBe('wrong_pin');
  expect((await ask(d, { type: 'bridge', id: 'u2', op: 'unlock', pin: '5678' })).ok).toBe(true);
});

test('five wrong PINs lock out every connection', async () => {
  const { port } = await setup();
  const a = await connectOne(port);
  await ask(a, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' });
  await ask(a, { type: 'bridge', id: 'l0', op: 'lock' });
  const b = await connectOne(port);
  for (let i = 0; i < 5; i++) {
    expect((await ask(b, { type: 'bridge', id: `w${i}`, op: 'unlock', pin: '0000' })).message).toBe('wrong_pin');
  }
  expect((await ask(a, { type: 'bridge', id: 'u1', op: 'unlock', pin: '1234' })).message).toBe('locked_out');
  expect((await ask(b, { type: 'bridge', id: 'u2', op: 'unlock', pin: '1234' })).message).toBe('locked_out');
});

test('a malformed bridge frame gets BAD_REQUEST bad_frame and the connection survives', async () => {
  const { fake, port } = await setup();
  const c = await connectOne(port);
  const bad = [
    { type: 'bridge', id: 'b1', op: 'explode' },
    { type: 'bridge', id: 'b2', op: 'unlock' },
    { type: 'bridge', id: 'b3', op: 'unlock', pin: 1234 },
    { type: 'bridge', id: 'b4', op: 'set_pin', pin: '1234', current: 5 },
  ];
  for (const frame of bad) {
    expect(await ask(c, frame)).toEqual({ type: 'result', id: frame.id, ok: false, code: 'BAD_REQUEST', message: 'bad_frame' });
  }
  c.ws.send(JSON.stringify({ type: 'bridge', op: 'unlock', pin: '1234' }));
  await waitFor(() => c.msgs.some((m) => m.type === 'error'));
  expect(c.msgs.find((m) => m.type === 'error')).toEqual({ type: 'error', code: 'BAD_REQUEST', message: 'bad_frame' });
  expect((await ask(c, { type: 'cmd', id: 'd1', body: { cmd: 'drop' } })).ok).toBe(true);
  expect(fake.cmds).toEqual([{ cmd: 'drop' }]);
});

test('the PIN is never echoed back or sent to roastd', async () => {
  const { fake, port } = await setup();
  const c = await connectOne(port);
  await ask(c, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '73915846' });
  await ask(c, { type: 'bridge', id: 'u1', op: 'unlock', pin: '11112222' });
  await ask(c, { type: 'bridge', id: 'b1', op: 'unlock', pin: 1234 });
  expect(JSON.stringify(c.msgs)).not.toMatch(/73915846|11112222/);
  expect(JSON.stringify(fake.cmds)).not.toMatch(/73915846|11112222/);
  expect(fake.cmds).toEqual([]);
});

const GATED_BODIES: Array<[string, Record<string, unknown>]> = [
  ['get_settings', { cmd: 'get_settings' }],
  ['list_machines', { cmd: 'list_machines' }],
  ['update_settings', { cmd: 'update_settings', patch: { locale: 'en' } }],
  ['reset_settings', { cmd: 'reset_settings' }],
  ['test_email', TEST_EMAIL],
  ['email', EMAIL],
];

test('a locked connection gets pin_required for every settings and e-mail command, and roastd sees nothing', async () => {
  const { fake, port } = await setup();
  const c = await connectOne(port);
  for (const [name, body] of GATED_BODIES) {
    const id = `g-${name}`;
    expect(await ask(c, { type: 'cmd', id, body })).toEqual({
      type: 'result',
      id,
      ok: false,
      code: 'BAD_REQUEST',
      message: 'pin_required',
    });
  }
  expect(fake.cmds).toEqual([]);
});

test('after unlock every settings and e-mail command is forwarded unchanged and answered under the browser id', async () => {
  const { fake, port } = await setup();
  fake.reply((c) => ({ ok: true, data: { echoed: c.cmd } }));
  const c = await connectOne(port);
  await ask(c, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' });
  for (const [name, body] of GATED_BODIES) {
    const id = `f-${name}`;
    expect(await ask(c, { type: 'cmd', id, body })).toEqual({ type: 'result', id, ok: true, data: { echoed: name } });
  }
  expect(fake.cmds).toEqual(GATED_BODIES.map(([, body]) => body));
});

test('list_batches still needs no PIN', async () => {
  const { fake, port } = await setup();
  const c = await connectOne(port);
  expect((await ask(c, { type: 'cmd', id: 'o2', body: { cmd: 'list_batches' } })).ok).toBe(true);
  expect(fake.cmds).toEqual([{ cmd: 'list_batches' }]);
});

test("roastd's reason for a refusal reaches the browser", async () => {
  const { fake, port } = await setup();
  fake.reply(() => ({ ok: false, code: 'INVALID_STATE', message: 'email is not set up', reason: 'email_not_set_up' }));
  const c = await connectOne(port);
  expect(await ask(c, { type: 'cmd', id: 'r1', body: { cmd: 'list_batches' } })).toEqual({
    type: 'result', id: 'r1', ok: false, code: 'INVALID_STATE', message: 'email is not set up', reason: 'email_not_set_up',
  });
});

test('a PIN change by one tab re-locks the others and pushes them bridge_status, while the acting tab stays unlocked', async () => {
  const { fake, port } = await setup();
  const a = await connectOne(port);
  await ask(a, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' });
  const b = await connectOne(port);
  await ask(b, { type: 'bridge', id: 'u1', op: 'unlock', pin: '1234' });
  expect((await ask(b, { type: 'cmd', id: 'g1', body: { cmd: 'get_settings' } })).ok).toBe(true);

  const bBefore = b.msgs.length;
  expect((await ask(a, { type: 'bridge', id: 'p2', op: 'set_pin', pin: '5678', current: '1234' })).data).toEqual({
    pinSet: true,
    unlocked: true,
  });
  await waitFor(() => b.msgs.length > bBefore);
  expect(b.msgs.at(-1)).toEqual({ type: 'bridge_status', pinSet: true, unlocked: false });
  expect(a.msgs.at(-1)).toEqual({ type: 'bridge_status', pinSet: true, unlocked: true });
  expect(JSON.stringify([a.msgs, b.msgs])).not.toMatch(/1234|5678|hash|salt/);

  const before = fake.cmds.length;
  expect((await ask(b, { type: 'cmd', id: 'g2', body: { cmd: 'get_settings' } })).message).toBe('pin_required');
  expect(fake.cmds.length).toBe(before);
  expect((await ask(a, { type: 'cmd', id: 'g3', body: { cmd: 'get_settings' } })).ok).toBe(true);
  expect((await ask(b, { type: 'bridge', id: 'u2', op: 'unlock', pin: '5678' })).ok).toBe(true);
  expect((await ask(b, { type: 'cmd', id: 'g4', body: { cmd: 'get_settings' } })).ok).toBe(true);
});

test('a closed tab is dropped from the PIN-change push', async () => {
  const { port } = await setup();
  const a = await connectOne(port);
  await ask(a, { type: 'bridge', id: 'p1', op: 'set_pin', pin: '1234' });
  const b = await connectOne(port);
  b.ws.close();
  await waitFor(() => b.closeCode() !== null);
  expect((await ask(a, { type: 'bridge', id: 'p2', op: 'set_pin', pin: '5678', current: '1234' })).ok).toBe(true);
});


/** The raw response to a WebSocket upgrade request, read to the end of the connection. */
function rawUpgrade(port: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const sock = connect(port, '127.0.0.1', () => {
      sock.write(`GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
    });
    let got = '';
    sock.on('data', (d) => (got += d.toString()));
    sock.on('close', () => resolve(got));
    sock.on('error', reject);
  });
}

test('with maxClients 2 a third upgrade is 503 and a freed slot is usable again', async () => {
  const { fake, port } = await setup(true, [], 2);
  const a = open(`ws://127.0.0.1:${port}/ws`);
  const b = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => a.msgs.length >= 1 && b.msgs.length >= 1);
  expect(await upgradeStatus(port, {})).toBe(503);
  expect(fake.connections()).toBe(2); // the refused one never reached roastd
  a.ws.close();
  await waitFor(() => fake.connections() === 1);
  expect(await upgradeStatus(port, {})).toBe(101);
});

test('a refused upgrade delivers its status line instead of a reset', async () => {
  const { port } = await setup(true, [], 1);
  const a = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => a.msgs.length >= 1);
  const raw = await rawUpgrade(port);
  expect(raw).toMatch(/^HTTP\/1\.1 503 Service Unavailable\r\n/);
});

test('a cross-site upgrade does not take a client slot', async () => {
  const { port } = await setup(true, [], 1);
  expect(await upgradeStatus(port, { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` })).toBe(403);
  const a = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => a.msgs.length >= 1);
});

test('a tab that has stopped answering is dropped, and frees its place and its link to roastd', async () => {
  const { fake, port } = await setup(true, [], 1, 250);
  const silent = new WebSocket(`ws://127.0.0.1:${port}/ws`, { autoPong: false });
  silent.on('error', () => {});
  cleanups.push(() => silent.terminate());
  await waitFor(() => fake.connections() === 1);
  await waitFor(() => fake.connections() === 0);
  const next = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => next.msgs.some((m) => m.type === 'snapshot'));
});

test('a tab that answers stays connected', async () => {
  const { fake, port } = await setup(true, [], undefined, 250);
  const tab = open(`ws://127.0.0.1:${port}/ws`);
  await waitFor(() => tab.msgs.some((m) => m.type === 'snapshot'));
  await new Promise((r) => setTimeout(r, 1100));
  expect(tab.ws.readyState).toBe(WebSocket.OPEN);
  expect(fake.connections()).toBe(1);
});
