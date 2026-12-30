import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { WebConfig } from '../src/config.js';
import { startServer } from '../src/server.js';
import { VOICE_PACKS } from '../src/voicePacks.js';

const good = gzipSync(JSON.stringify({ clips: { on: 'AAAA' } }));
const pack = (body: Buffer) => ({ bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') });

let dir: string;
let source: Server;
let served: Record<string, Buffer>;
let asked: string[];
let app: { port: number; close(): Promise<void> };

async function start(over: Partial<WebConfig> = {}): Promise<void> {
  app = await startServer({
    host: '127.0.0.1',
    port: 0,
    socketPath: join(dir, 'none.sock'),
    staticDir: dir,
    allowedHosts: [],
    pinFile: join(dir, 'pin.json'),
    voicesDir: join(dir, 'voices'),
    voicesUrl: `http://127.0.0.1:${(source.address() as AddressInfo).port}/r`,
    voicePacks: { vi: pack(good), en: pack(good) },
    ...over,
  });
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'voices-'));
  asked = [];
  served = { '/r/voice-vi.json.gz': good };
  source = createServer((req, res) => {
    asked.push(req.url!);
    const body = served[req.url!];
    if (body) res.end(body);
    else res.writeHead(404).end();
  });
  await new Promise<void>((r) => source.listen(0, '127.0.0.1', r));
});
afterEach(async () => {
  await app.close();
  await new Promise((r) => source.close(r));
  rmSync(dir, { recursive: true, force: true });
});

const call = (path: string, method = 'GET', headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${app.port}/api/voices${path}`, { method, headers });
const installed = async (): Promise<string[]> =>
  ((await (await call('')).json()) as { voices: Array<{ lang: string; installed: boolean }> }).voices.filter((v) => v.installed).map((v) => v.lang);

test('nothing is on the Pi, and nothing is downloaded, until a language is asked for; then that one only', async () => {
  await start();
  expect(await installed()).toEqual([]);
  expect((await call('/vi/clips')).status).toBe(404);
  expect(asked).toEqual([]);

  expect((await call('/vi', 'PUT')).status).toBe(200);
  expect(await installed()).toEqual(['vi']);
  expect(asked).toEqual(['/r/voice-vi.json.gz']);
  const clips = await call('/vi/clips');
  expect(await clips.json()).toEqual({ clips: { on: 'AAAA' } });
  expect((await call('/vi/clips', 'GET', { 'If-None-Match': clips.headers.get('etag')! })).status).toBe(304);

  expect((await call('/vi', 'DELETE')).status).toBe(200);
  expect(await installed()).toEqual([]);
  expect(readdirSync(join(dir, 'voices'))).toEqual([]);
});

test('a file that is not the expected one is refused and leaves nothing behind', async () => {
  await start();
  served['/r/voice-vi.json.gz'] = Buffer.from(good.map((b, i) => (i === 12 ? b ^ 1 : b))); // same length
  expect((await call('/vi', 'PUT')).status).toBe(502);
  served['/r/voice-vi.json.gz'] = Buffer.concat([good, good]);
  expect((await call('/vi', 'PUT')).status).toBe(502);
  expect((await call('/en', 'PUT')).status).toBe(502); // not there at all
  expect(await installed()).toEqual([]);
});

test('two presses at once share a download', async () => {
  await start();
  const both = await Promise.all([call('/vi', 'PUT'), call('/vi', 'PUT')]);
  expect(both.map((r) => r.status)).toEqual([200, 200]);
  expect(asked).toHaveLength(1);
});

test('a remade voice is not mixed up with the one before it', async () => {
  await start();
  await call('/vi', 'PUT');
  await app.close();
  const newer = gzipSync(JSON.stringify({ clips: { on: 'BBBB' } }));
  served['/r/voice-vi.json.gz'] = newer;
  await start({ voicePacks: { vi: pack(newer) } });
  expect(await installed()).toEqual([]);
  await call('/vi', 'PUT');
  expect(await (await call('/vi/clips')).json()).toEqual({ clips: { on: 'BBBB' } });
  expect(readdirSync(join(dir, 'voices'))).toHaveLength(1);
});

test('only languages of the catalog, only from this page, and only with the app PIN when it is on', async () => {
  await start({ appPin: '1234' });
  expect((await call('')).status).toBe(401);
  expect((await call('/vi', 'PUT')).status).toBe(401);
  await app.close();
  await start();
  for (const lang of ['/fr', '/constructor', '/..%2fpin']) expect((await call(lang, 'PUT')).status).toBe(404);
  expect((await call('/vi', 'PUT', { Origin: 'http://evil.example' })).status).toBe(403);
  expect((await call('/vi', 'POST')).status).toBe(405);
  expect(asked).toEqual([]);
});

test('the catalog of this version names real files', () => {
  for (const [lang, { bytes, sha256 }] of Object.entries(VOICE_PACKS)) {
    expect(bytes, lang).toBeGreaterThan(100_000);
    expect(sha256, lang).toMatch(/^[0-9a-f]{64}$/);
  }
});
