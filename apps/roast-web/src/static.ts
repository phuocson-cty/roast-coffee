import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function reply(res: ServerResponse, status: number, text: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  res.end(text);
}

/**
 * Serves the built SPA from `dir`: files under `assets/` are hashed, so they cache for a year; everything else
 * (`index.html`) revalidates. A path with no extension is a client-side route and gets `index.html`.
 */
export function createStaticHandler(dir: string): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const root = resolve(dir);
  return async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });

    let pathname: string;
    try {
      // Not through `new URL`: it would fold "/%2e%2e/" into the path before we could refuse it.
      pathname = decodeURIComponent((req.url ?? '/').split(/[?#]/, 1)[0] ?? '/');
    } catch {
      return reply(res, 404, 'Not Found');
    }
    if (!pathname.startsWith('/') || pathname.includes('\0') || pathname.split(/[\\/]/).includes('..')) {
      return reply(res, 404, 'Not Found');
    }

    let file = resolve(root, '.' + pathname);
    if (file !== root && !file.startsWith(root + sep)) return reply(res, 404, 'Not Found');

    let fallback = false;
    let info = await stat(file).catch(() => null);
    if (info?.isDirectory() || (!info && extname(pathname) === '')) {
      file = resolve(root, 'index.html');
      fallback = true;
      info = await stat(file).catch(() => null);
    }
    if (!info?.isFile()) return reply(res, 404, 'Not Found');

    let body: Buffer;
    try {
      body = await readFile(file);
    } catch {
      return reply(res, 404, 'Not Found');
    }
    const immutable = !fallback && pathname.startsWith('/assets/');
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(body.length),
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      // The buttons write to the batch log: no other page may frame this one and click them for the operator.
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}
