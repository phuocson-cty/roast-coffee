import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { RoastdClient, type BatchData } from '@roast/protocol';
import { artisanCsv } from '@roast/export';
import type { WebConfig } from '../src/config.js';
import { createExportHandler } from '../src/exportRoutes.js';
import { startServer } from '../src/server.js';
import { startFakeRoastd, type FakeRoastd } from './fakeRoastd.js';

const TZ = 'Asia/Ho_Chi_Minh';
/** What the server uses when no zone is given: the zone of the machine running the tests. */
const MACHINE_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const NO_SOCKET = `${process.platform === 'win32' ? '\\\\.\\pipe\\' : '/tmp/'}roast-web-export-no-such-socket-${process.pid}`;

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** A real `BatchData`: a dropped batch with a few samples and events. */
function makeBatch(id: string, status: 'dropped' | 'aborted' | 'roasting' = 'dropped'): BatchData {
  return {
    meta: {
      id,
      lot: 'Cau Dat',
      weightKg: 15,
      roastedKg: status === 'dropped' ? 12.9 : null,
      operator: 'Lan',
      profileId: 'simulator',
      chargeAt: Date.UTC(2026, 11, 8, 0, 30), // 2026-12-08 07:30 in Asia/Ho_Chi_Minh
      endedAt: status === 'roasting' ? null : Date.UTC(2026, 11, 8, 0, 41),
      status,
    },
    samples: Array.from({ length: 30 }, (_, i) => ({ t: i, bt: 100 + i, et: 150 + i / 2, ror: i === 0 ? null : 6 })),
    events: [
      { type: 'CHARGE', t: 0, bt: 100, et: 150, source: 'auto' },
      { type: 'FC', t: 20, bt: 120, et: 160, source: 'manual' },
      { type: 'DROP', t: 29, bt: 129, et: 164.5, source: 'manual' },
    ],
    summary: null,
  };
}

const BATCHES: Record<string, BatchData> = {
  'PS-20261208-01': makeBatch('PS-20261208-01'),
  'PS-20261208-02': makeBatch('PS-20261208-02', 'roasting'),
  'PS-20261208-03': makeBatch('PS-20261208-03', 'aborted'),
};

function serveBatches(fake: FakeRoastd): void {
  fake.reply((c) => {
    if (c.cmd !== 'get_batch') return { ok: false, code: 'BAD_REQUEST', message: 'unexpected' };
    const b = BATCHES[c.batchId];
    return b ? { ok: true, data: b } : { ok: false, code: 'NOT_FOUND', message: `no batch ${c.batchId}` };
  });
}

async function setup(withFake = true, allowedHosts: string[] = []) {
  const pinDir = mkdtempSync(join(tmpdir(), 'roast-web-export-'));
  cleanups.push(() => rmSync(pinDir, { recursive: true, force: true }));
  const fake = withFake ? await startFakeRoastd() : null;
  if (fake) serveBatches(fake);
  const cfg: WebConfig = {
    host: '127.0.0.1',
    port: 0,
    socketPath: fake?.path ?? NO_SOCKET,
    staticDir: process.cwd(),
    allowedHosts,
    pinFile: join(pinDir, 'pin.json'),
    voicesDir: join(pinDir, 'voices'),
    voicesUrl: 'http://127.0.0.1:9',
  };
  const server = await startServer(cfg, undefined);
  cleanups.push(async () => {
    await server.close();
    await fake?.stop();
  });
  return { fake: fake as FakeRoastd, port: server.port };
}

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

/** Sends `path` as given (http.request does not normalise it). */
function call(port: number, path: string, method = 'GET', headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (d: Buffer) => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

const ID = 'PS-20261208-01';

test('csv is the Artisan file of the batch', async () => {
  const { port } = await setup();
  const r = await call(port, `/api/batches/${ID}/export.csv`);
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
  expect(r.headers['content-disposition']).toBe(`attachment; filename="${ID}.csv"`);
  expect(r.headers['cache-control']).toBe('no-store');
  expect(r.headers['x-content-type-options']).toBe('nosniff');
  const text = r.body.toString('utf8');
  const firstLine = artisanCsv(BATCHES[ID]!, MACHINE_TZ).split('\r\n')[0]!;
  expect(text.startsWith(firstLine)).toBe(true);
  expect(Number(r.headers['content-length'])).toBe(r.body.length);
});

test('json is the roast-coffee batch format', async () => {
  const { port } = await setup();
  const r = await call(port, `/api/batches/${ID}/export.json`);
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
  expect(r.headers['content-disposition']).toBe(`attachment; filename="${ID}.json"`);
  const j = JSON.parse(r.body.toString('utf8'));
  expect(j.format).toBe('roast-coffee/batch');
  expect(j.meta.id).toBe(ID);
});

test('png starts with the PNG signature', async () => {
  const { port } = await setup();
  const r = await call(port, `/api/batches/${ID}/export.png`);
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toBe('image/png');
  expect(r.headers['content-disposition']).toBe(`attachment; filename="${ID}.png"`);
  expect([...r.body.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
});

test('an aborted batch can be exported', async () => {
  const { port } = await setup();
  expect((await call(port, '/api/batches/PS-20261208-03/export.json')).status).toBe(200);
});

test('HEAD returns the headers and no body', async () => {
  const { port } = await setup();
  const r = await call(port, `/api/batches/${ID}/export.csv`, 'HEAD');
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
  expect(r.headers['content-disposition']).toBe(`attachment; filename="${ID}.csv"`);
  expect(r.body.length).toBe(0);
});

test('the one-shot link to roastd is closed after each request', async () => {
  const { fake, port } = await setup();
  await call(port, `/api/batches/${ID}/export.json`);
  expect(fake.hellos.at(-1)).toMatchObject({ client: 'roast-web', user: 'web' });
  const until = Date.now() + 2000;
  while (fake.connections() > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
  expect(fake.connections()).toBe(0);
});

test('an unknown batch is 404 JSON', async () => {
  const { port } = await setup();
  const r = await call(port, '/api/batches/PS-NOPE/export.csv');
  expect(r.status).toBe(404);
  expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
  expect(JSON.parse(r.body.toString('utf8'))).toEqual({ error: 'not_found' });
});

test('a bad id is refused and never reaches roastd', async () => {
  const { fake, port } = await setup();
  for (const id of ['..%2f', '..%2f..%2fetc%2fpasswd', 'a%00b', 'a'.repeat(65), '%E0%A4%A', 'a%20b']) {
    const r = await call(port, `/api/batches/${id}/export.csv`);
    expect([400, 404], id).toContain(r.status);
  }
  expect(fake.hellos).toHaveLength(0);
  expect(fake.cmds).toHaveLength(0);
});

test('a batch that is still roasting is 409', async () => {
  const { port } = await setup();
  const r = await call(port, '/api/batches/PS-20261208-02/export.csv');
  expect(r.status).toBe(409);
});

test('roastd closed is 502', async () => {
  const { fake, port } = await setup();
  await fake.stop();
  expect((await call(port, `/api/batches/${ID}/export.csv`)).status).toBe(502);
});

test('roastd never started is 502', async () => {
  const { port } = await setup(false);
  expect((await call(port, `/api/batches/${ID}/export.json`)).status).toBe(502);
});

test('a foreign Host is 403', async () => {
  const { fake, port } = await setup();
  const r = await call(port, `/api/batches/${ID}/export.csv`, 'GET', { Host: 'evil.example' });
  expect(r.status).toBe(403);
  expect(fake.hellos).toHaveLength(0);
});

test('a configured extra host is accepted', async () => {
  const { port } = await setup(true, ['roast.example']);
  const r = await call(port, `/api/batches/${ID}/export.json`, 'GET', { Host: 'roast.example' });
  expect(r.status).toBe(200);
});

test('POST is 405', async () => {
  const { port } = await setup();
  const r = await call(port, `/api/batches/${ID}/export.csv`, 'POST');
  expect(r.status).toBe(405);
  expect(r.headers['allow']).toBe('GET, HEAD');
});

test('an unknown api path is 404 JSON, not the app', async () => {
  const { port } = await setup();
  const r = await call(port, '/api/nope');
  expect(r.status).toBe(404);
  expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
  expect(JSON.parse(r.body.toString('utf8'))).toEqual({ error: 'not_found' });
  expect((await call(port, `/api/batches/${ID}/export.pdf`)).status).toBe(404);
});

test('health is still 200', async () => {
  const { port } = await setup();
  const r = await call(port, '/api/health');
  expect(r.status).toBe(200);
  expect(r.body.toString('utf8')).toBe('{"ok":true}');
});

/** An export handler on its own http server, in front of `fake`. */
async function handlerServer(fake: FakeRoastd, opts: { maxPng?: number; maxExports?: number; timeoutMs?: number }): Promise<number> {
  const handler = createExportHandler((hello) => RoastdClient.connect(fake.path, hello), {
    allowedHosts: [],
    timeZone: TZ,
    ...opts,
  });
  const http: Server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  cleanups.push(async () => {
    http.closeAllConnections();
    await new Promise((r) => http.close(r));
    await fake.stop();
  });
  return (http.address() as AddressInfo).port;
}

test('the csv date and time are in the configured time zone, not the machine zone', async () => {
  const fake = await startFakeRoastd();
  serveBatches(fake);
  const port = await handlerServer(fake, {});
  const r = await call(port, `/api/batches/${ID}/export.csv`);
  expect(r.status).toBe(200);
  const firstLine = r.body.toString('utf8').split('\r\n')[0]!;
  expect(firstLine).toBe(artisanCsv(BATCHES[ID]!, TZ).split('\r\n')[0]);
  expect(firstLine).toContain('07:30'); // CHARGE is 00:30 UTC
});

async function waitFor(pred: () => boolean, ms = 3000): Promise<void> {
  const until = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > until) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('with maxPng 1, two simultaneous png requests give one 200 and one 503', async () => {
  const fake = await startFakeRoastd();
  // get_batch waits on a gate, so the first request is still in flight when the second arrives
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.reply(async (c) => {
    await gate;
    const b = c.cmd === 'get_batch' ? BATCHES[c.batchId] : undefined;
    return b ? { ok: true, data: b } : { ok: false, code: 'NOT_FOUND', message: 'no batch' };
  });
  const port = await handlerServer(fake, { maxPng: 1 });
  const first = call(port, `/api/batches/${ID}/export.png`);
  await waitFor(() => fake.cmds.length === 1); // the first request holds the slot at roastd
  const second = await call(port, `/api/batches/${ID}/export.png`);
  expect(second.status).toBe(503);
  expect(second.headers['retry-after']).toBe('2');
  release();
  expect((await first).status).toBe(200);
  // the slot is free again afterwards
  expect((await call(port, `/api/batches/${ID}/export.png`)).status).toBe(200);
});

test('a roastd that never answers get_batch is 502 and its link is closed', async () => {
  const fake = await startFakeRoastd();
  fake.reply(() => new Promise<never>(() => {}));
  const port = await handlerServer(fake, { timeoutMs: 300 });
  const r = await call(port, `/api/batches/${ID}/export.csv`);
  expect(r.status).toBe(502);
  await waitFor(() => fake.hellos.length === 1);
  await waitFor(() => fake.connections() === 0);
});

test('a link that connects after the timeout is 502 and closes itself', async () => {
  const fake = await startFakeRoastd({ snapshotDelayMs: 500 });
  // an unfixed late link would send get_batch, wait on this reply for ever and stay open
  fake.reply(() => new Promise<never>(() => {}));
  const port = await handlerServer(fake, { timeoutMs: 150 });
  const r = await call(port, `/api/batches/${ID}/export.csv`);
  expect(r.status).toBe(502);
  await waitFor(() => fake.hellos.length === 1);
  await waitFor(() => fake.connections() === 0);
  expect(fake.cmds).toHaveLength(0); // the late link closed itself without asking for the batch
});

/** A fake roastd whose get_batch waits on a gate; `release` opens it. */
async function gatedFake(): Promise<{ fake: FakeRoastd; release: () => void }> {
  const fake = await startFakeRoastd();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fake.reply(async (c) => {
    await gate;
    const b = c.cmd === 'get_batch' ? BATCHES[c.batchId] : undefined;
    return b ? { ok: true, data: b } : { ok: false, code: 'NOT_FOUND', message: 'no batch' };
  });
  return { fake, release };
}

test('with maxExports 2, a third simultaneous csv request is 503 and never reaches roastd', async () => {
  const { fake, release } = await gatedFake();
  const port = await handlerServer(fake, { maxExports: 2 });
  const first = call(port, `/api/batches/${ID}/export.csv`);
  const second = call(port, `/api/batches/${ID}/export.json`);
  await waitFor(() => fake.cmds.length === 2);
  const third = await call(port, `/api/batches/${ID}/export.csv`);
  expect(third.status).toBe(503);
  expect(third.headers['retry-after']).toBe('2');
  expect(JSON.parse(third.body.toString('utf8'))).toEqual({ error: 'busy' });
  expect(fake.hellos).toHaveLength(2);
  release();
  expect((await first).status).toBe(200);
  expect((await second).status).toBe(200);
  expect((await call(port, `/api/batches/${ID}/export.csv`)).status).toBe(200);
});

test('the default allows four exports at once and refuses the fifth', async () => {
  const { fake, release } = await gatedFake();
  const port = await handlerServer(fake, {});
  const held = [1, 2, 3, 4].map(() => call(port, `/api/batches/${ID}/export.csv`));
  await waitFor(() => fake.cmds.length === 4);
  expect((await call(port, `/api/batches/${ID}/export.csv`)).status).toBe(503);
  release();
  for (const h of held) expect((await h).status).toBe(200);
});

test('a cheap reject does not take an export slot', async () => {
  const { fake, release } = await gatedFake();
  const port = await handlerServer(fake, { maxExports: 1 });
  const held = call(port, `/api/batches/${ID}/export.csv`);
  await waitFor(() => fake.cmds.length === 1);
  expect((await call(port, `/api/batches/${ID}/export.csv`, 'POST')).status).toBe(405);
  expect((await call(port, '/api/batches/a%20b/export.csv')).status).toBe(400);
  release();
  expect((await held).status).toBe(200);
});

test('the export slot is released after an error response', async () => {
  const fake = await startFakeRoastd();
  serveBatches(fake);
  const port = await handlerServer(fake, { maxExports: 1 });
  expect((await call(port, '/api/batches/PS-NOPE/export.csv')).status).toBe(404);
  expect((await call(port, '/api/batches/PS-20261208-02/export.csv')).status).toBe(409);
  expect((await call(port, `/api/batches/${ID}/export.csv`)).status).toBe(200);
});

test('a roastd BAD_REQUEST is 400 bad_request, not 502', async () => {
  const fake = await startFakeRoastd();
  fake.reply(() => ({ ok: false, code: 'BAD_REQUEST', message: 'batchId is invalid' }));
  const port = await handlerServer(fake, {});
  const r = await call(port, `/api/batches/${ID}/export.csv`);
  expect(r.status).toBe(400);
  expect(JSON.parse(r.body.toString('utf8'))).toEqual({ error: 'bad_request' });
});

test('another roastd error stays 502', async () => {
  const fake = await startFakeRoastd();
  fake.reply(() => ({ ok: false, code: 'INTERNAL', message: 'boom' }));
  const port = await handlerServer(fake, {});
  expect((await call(port, `/api/batches/${ID}/export.csv`)).status).toBe(502);
});
