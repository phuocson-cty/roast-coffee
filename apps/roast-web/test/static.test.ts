import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createStaticHandler } from '../src/static.js';

let dir: string;
let server: Server;
let port: number;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'roast-web-static-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>roast</title>');
  writeFileSync(join(dir, 'assets', 'app-abc.js'), 'console.log(1)');
  writeFileSync(join(dir, 'assets', 'app.css'), 'body{}');
  const handler = createStaticHandler(dir);
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

/** Sends `path` as given (http.request does not normalise it). */
function get(path: string, method = 'GET'): Promise<{ status: number; headers: Record<string, unknown>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('/ serves index.html with no-cache', async () => {
  const r = await get('/');
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toMatch(/^text\/html/);
  expect(r.headers['cache-control']).toBe('no-cache');
  expect(r.body).toContain('<title>roast</title>');
});

test('a hashed asset is immutable and typed', async () => {
  const r = await get('/assets/app-abc.js');
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toMatch(/^text\/javascript/);
  expect(r.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  expect(r.body).toBe('console.log(1)');
});

test('css is served as text/css', async () => {
  const r = await get('/assets/app.css');
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toMatch(/^text\/css/);
});

test('a route without an extension falls back to index.html', async () => {
  const r = await get('/batches');
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toMatch(/^text\/html/);
  expect(r.body).toContain('<title>roast</title>');
});

test('a missing file with an extension is 404', async () => {
  expect((await get('/missing.js')).status).toBe(404);
});

test('paths that climb out of the directory are 404', async () => {
  expect((await get('/../package.json')).status).toBe(404);
  expect((await get('/%2e%2e/%2e%2e/etc/passwd')).status).toBe(404);
});

test('a non-GET method is 405', async () => {
  const r = await get('/', 'POST');
  expect(r.status).toBe(405);
  expect(r.headers['allow']).toBe('GET, HEAD');
});

test('a static response cannot be framed by another page', async () => {
  for (const path of ['/', '/assets/app-abc.js', '/some/route']) {
    const r = await get(path);
    expect(r.headers['x-frame-options'], path).toBe('DENY');
    expect(r.headers['content-security-policy'], path).toBe("frame-ancestors 'none'");
  }
});
