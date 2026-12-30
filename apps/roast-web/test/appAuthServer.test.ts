import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import type { BatchData } from '@roast/protocol';
import type { WebConfig } from '../src/config.js';
import { startServer } from '../src/server.js';
import { startFakeRoastd, type FakeRoastd } from './fakeRoastd.js';

const PIN = 'door-code-4711';
const ID = 'PS-20261208-01';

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

const BATCH: BatchData = {
  meta: {
    id: ID,
    lot: 'Cau Dat',
    weightKg: 15,
    roastedKg: 12.9,
    operator: 'Lan',
    profileId: 'simulator',
    chargeAt: Date.UTC(2026, 11, 8, 0, 30),
    endedAt: Date.UTC(2026, 11, 8, 0, 41),
    status: 'dropped',
  },
  samples: Array.from({ length: 30 }, (_, i) => ({ t: i, bt: 100 + i, et: 150 + i / 2, ror: i === 0 ? null : 6 })),
  events: [{ type: 'CHARGE', t: 0, bt: 100, et: 150, source: 'auto' }],
  summary: null,
};

async function setup(appPin: string | null = PIN, maxClients?: number) {
  const dir = mkdtempSync(join(tmpdir(), 'roast-web-appauth-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>roast</title>');
  const fake = await startFakeRoastd();
  fake.reply((c) => (c.cmd === 'get_batch' && c.batchId === ID ? { ok: true, data: BATCH } : { ok: true }));
  const cfg: WebConfig = {
    host: '127.0.0.1',
    port: 0,
    socketPath: fake.path,
    staticDir: dir,
    allowedHosts: [],
    pinFile: join(dir, 'pin.json'),
    voicesDir: join(dir, 'voices'),
    voicesUrl: 'http://127.0.0.1:9',
    maxClients,
    appPin: appPin ?? undefined,
  };
  const server = await startServer(cfg, undefined);
  cleanups.push(async () => {
    await server.close();
    await fake.stop();
  });
  return { fake: fake as FakeRoastd, port: server.port };
}

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
}

function call(port: number, method: string, path: string, headers: Record<string, string> = {}, body?: string | Buffer): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (d: Buffer) => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function login(port: number, pin: string, headers: Record<string, string> = {}): Promise<Reply> {
  return call(port, 'POST', '/api/app-login', { ...JSON_HEADERS, ...headers }, JSON.stringify({ pin }));
}

/** The `roast_session=<id>` pair of a login reply, as the browser would send it back. */
async function sessionCookie(port: number): Promise<string> {
  const r = await login(port, PIN);
  expect(r.status).toBe(200);
  const setCookie = r.headers['set-cookie']?.[0];
  if (typeof setCookie !== 'string') throw new Error('no Set-Cookie');
  return setCookie.split(';')[0]!;
}

/** Opens `/ws`; resolves with the HTTP status of a refusal, or 101 when the upgrade went through. */
function upgradeStatus(port: number, headers: Record<string, string> = {}): Promise<{ status: number; ws: WebSocket }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    cleanups.push(() => ws.terminate());
    ws.on('open', () => resolve({ status: 101, ws }));
    ws.on('unexpected-response', (_req, res) => {
      resolve({ status: res.statusCode ?? 0, ws });
      res.resume();
    });
    ws.on('error', () => {});
  });
}

test('with no app PIN, app-status says disabled and nothing else changes', async () => {
  const { port, fake } = await setup(null);
  const status = await call(port, 'GET', '/api/app-status');
  expect(status.status).toBe(200);
  expect(JSON.parse(status.text)).toEqual({ enabled: false, locked: false });
  expect(status.headers['cache-control']).toBe('no-store');
  expect((await call(port, 'GET', `/api/batches/${ID}/export.csv`)).status).toBe(200);
  const { status: wsStatus } = await upgradeStatus(port);
  expect(wsStatus).toBe(101);
  await waitFor(() => fake.hellos.length >= 1);
  // The login routes do not exist when there is nothing to log in to.
  expect((await login(port, PIN)).status).toBe(404);
  expect((await call(port, 'POST', '/api/app-logout')).status).toBe(404);
});

test('an empty app PIN is the same as none', async () => {
  const { port } = await setup('');
  expect(JSON.parse((await call(port, 'GET', '/api/app-status')).text)).toEqual({ enabled: false, locked: false });
  expect((await upgradeStatus(port)).status).toBe(101);
});

test('app-status reports locked until the session cookie is sent', async () => {
  const { port } = await setup();
  expect(JSON.parse((await call(port, 'GET', '/api/app-status')).text)).toEqual({ enabled: true, locked: true });
  const cookie = await sessionCookie(port);
  expect(JSON.parse((await call(port, 'GET', '/api/app-status', { Cookie: cookie })).text)).toEqual({ enabled: true, locked: false });
  expect(JSON.parse((await call(port, 'GET', '/api/app-status', { Cookie: 'roast_session=' + 'a'.repeat(64) })).text)).toEqual({
    enabled: true,
    locked: true,
  });
});

test('the ws upgrade without a cookie is 401 and roastd is never contacted', async () => {
  const { port, fake } = await setup();
  const none = await upgradeStatus(port);
  const forged = await upgradeStatus(port, { Cookie: 'roast_session=' + 'b'.repeat(64) });
  const junk = await upgradeStatus(port, { Cookie: 'roast_session=%%%; =; ;;' });
  expect([none.status, forged.status, junk.status]).toEqual([401, 401, 401]);
  await new Promise((r) => setTimeout(r, 150));
  expect(fake.hellos).toEqual([]);
  expect(fake.connections()).toBe(0);
});

test('the ws upgrade with the cookie from a login connects and gets the snapshot', async () => {
  const { port, fake } = await setup();
  const cookie = await sessionCookie(port);
  const msgs: string[] = [];
  const { status, ws } = await upgradeStatus(port, { Cookie: cookie });
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString()).type));
  expect(status).toBe(101);
  await waitFor(() => msgs.includes('snapshot'));
  expect(fake.hellos.length).toBe(1);
});

test('a refused upgrade takes no client slot, and 401 comes before the client cap', async () => {
  const { port } = await setup(PIN, 1);
  const cookie = await sessionCookie(port);
  for (let i = 0; i < 3; i++) expect((await upgradeStatus(port)).status).toBe(401);
  expect((await upgradeStatus(port, { Cookie: cookie })).status).toBe(101); // the one slot is still free
  expect((await upgradeStatus(port)).status).toBe(401); // full, but the stranger is told 401, not 503
  expect((await upgradeStatus(port, { Cookie: cookie })).status).toBe(503);
});

test('batch exports need the cookie: 401 without, 200 with, and roastd is not asked without', async () => {
  const { port, fake } = await setup();
  const path = `/api/batches/${ID}/export.csv`;
  const denied = await call(port, 'GET', path);
  expect(denied.status).toBe(401);
  expect(JSON.parse(denied.text)).toEqual({ error: 'unauthorized' });
  expect(denied.headers['cache-control']).toBe('no-store');
  expect((await call(port, 'HEAD', path, { Cookie: 'roast_session=' + 'c'.repeat(64) })).status).toBe(401);
  expect((await call(port, 'GET', `/api/batches/nope/export.json`)).status).toBe(401);
  expect(fake.hellos).toEqual([]);
  const cookie = await sessionCookie(port);
  const ok = await call(port, 'GET', path, { Cookie: cookie });
  expect(ok.status).toBe(200);
  expect(ok.headers['content-type']).toBe('text/csv; charset=utf-8');
});

test('health and the static shell stay public', async () => {
  const { port } = await setup();
  expect((await call(port, 'GET', '/api/health')).status).toBe(200);
  const shell = await call(port, 'GET', '/');
  expect(shell.status).toBe(200);
  expect(shell.text).toContain('<title>roast</title>');
});

test('login answers wrong_pin 401, a bad body 400, and a wrong content type 415', async () => {
  const { port } = await setup();
  const wrong = await login(port, 'nope-nope');
  expect(wrong.status).toBe(401);
  expect(JSON.parse(wrong.text)).toEqual({ error: 'wrong_pin' });
  expect(wrong.headers['set-cookie']).toBeUndefined();
  expect(wrong.headers['cache-control']).toBe('no-store');
  expect((await call(port, 'POST', '/api/app-login', JSON_HEADERS, 'not json')).status).toBe(400);
  expect((await call(port, 'POST', '/api/app-login', JSON_HEADERS, JSON.stringify({ pin: 12345 }))).status).toBe(400);
  expect((await call(port, 'POST', '/api/app-login', JSON_HEADERS, JSON.stringify([PIN]))).status).toBe(400);
  expect((await call(port, 'POST', '/api/app-login', JSON_HEADERS, '')).status).toBe(400);
  const plain = await call(port, 'POST', '/api/app-login', { 'Content-Type': 'text/plain' }, JSON.stringify({ pin: PIN }));
  expect(plain.status).toBe(415);
  const form = await call(port, 'POST', '/api/app-login', { 'Content-Type': 'application/x-www-form-urlencoded' }, `pin=${PIN}`);
  expect(form.status).toBe(415);
  const charset = await call(port, 'POST', '/api/app-login', { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ pin: PIN }));
  expect(charset.status).toBe(200);
});

test('login only takes POST', async () => {
  const { port } = await setup();
  const r = await call(port, 'GET', '/api/app-login');
  expect(r.status).toBe(405);
  expect(r.headers.allow).toBe('POST');
});

test('a successful login sets the cookie and says ok', async () => {
  const { port } = await setup();
  const r = await login(port, PIN);
  expect(r.status).toBe(200);
  expect(JSON.parse(r.text)).toEqual({ ok: true });
  expect(r.headers['cache-control']).toBe('no-store');
  expect(r.headers['set-cookie']?.[0]).toMatch(/^roast_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200$/);
  expect(r.text).not.toContain(PIN);
});

test('a login from a foreign Origin is 403, a same-origin one passes', async () => {
  const { port } = await setup();
  const foreign = await login(port, PIN, { Origin: 'http://evil.example' });
  expect(foreign.status).toBe(403);
  expect(foreign.headers['set-cookie']).toBeUndefined();
  expect((await login(port, PIN, { Origin: 'not a url' })).status).toBe(403);
  expect((await login(port, PIN, { Origin: `http://127.0.0.1:${port}` })).status).toBe(200);
});

test('a login with a Host that is not allowed is 403', async () => {
  const { port } = await setup();
  expect((await login(port, PIN, { Host: 'evil.example' })).status).toBe(403);
  expect((await call(port, 'GET', '/api/app-status', { Host: 'evil.example' })).status).toBe(403);
});

test('a body above 1 KiB is refused with 413 and is not parsed', async () => {
  const { port } = await setup();
  const big = JSON.stringify({ pin: PIN, pad: 'x'.repeat(2048) });
  const r = await call(port, 'POST', '/api/app-login', JSON_HEADERS, big);
  expect(r.status).toBe(413);
  expect(r.headers['set-cookie']).toBeUndefined();
  // 1 KiB exactly is still read
  const pad = 1024 - JSON.stringify({ pin: PIN, pad: '' }).length;
  const edge = JSON.stringify({ pin: PIN, pad: 'x'.repeat(pad) });
  expect(edge.length).toBe(1024);
  expect((await call(port, 'POST', '/api/app-login', JSON_HEADERS, edge)).status).toBe(200);
});

test('a chunked body above 1 KiB is refused with 413 too', async () => {
  const { port } = await setup();
  const status = await new Promise<number>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '/api/app-login', method: 'POST', headers: JSON_HEADERS }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.write('{"pin":"' + 'x'.repeat(900));
    req.write('y'.repeat(900));
    req.end('"}');
  });
  expect(status).toBe(413);
});

test('five wrong PINs lock the login route with 429 and Retry-After, even for the right PIN', async () => {
  const { port } = await setup();
  for (let i = 0; i < 5; i++) expect((await login(port, `wrong-${i}`)).status).toBe(401);
  const locked = await login(port, PIN);
  expect(locked.status).toBe(429);
  expect(JSON.parse(locked.text)).toEqual({ error: 'locked_out' });
  expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
  expect(Number(locked.headers['retry-after'])).toBeLessThanOrEqual(30);
  expect(locked.headers['set-cookie']).toBeUndefined();
});

test('logout ends the session and clears the cookie', async () => {
  const { port } = await setup();
  const cookie = await sessionCookie(port);
  const r = await call(port, 'POST', '/api/app-logout', { Cookie: cookie });
  expect(r.status).toBe(200);
  expect(JSON.parse(r.text)).toEqual({ ok: true });
  expect(r.headers['set-cookie']?.[0]).toBe('roast_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
  expect((await call(port, 'GET', `/api/batches/${ID}/export.csv`, { Cookie: cookie })).status).toBe(401);
  expect((await upgradeStatus(port, { Cookie: cookie })).status).toBe(401);
  expect((await call(port, 'POST', '/api/app-logout', { Origin: 'http://evil.example' })).status).toBe(403);
});
