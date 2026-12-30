import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { OPERATOR_MAX, RoastdClient } from '@roast/protocol';
import { WebSocketServer } from 'ws';
import { createAppAuth, type AppAuth } from './appAuth.js';
import { attachBridge, type ConnectRoastd } from './bridge.js';
import type { WebConfig } from './config.js';
import { createExportHandler } from './exportRoutes.js';
import { hostAllowed } from './hostCheck.js';
import { PinStore } from './pin.js';
import { createStaticHandler } from './static.js';
import { VoiceStore } from './voicePacks.js';
import { createVoiceHandler } from './voiceRoutes.js';

/** A browser frame carries one small JSON command; roastd's own line limit is 64 KiB too. */
const MAX_PAYLOAD_BYTES = 65536;
/** Each browser tab holds one WebSocket and one link to roastd; the roaster's screens are few, so a handful is plenty. */
const DEFAULT_MAX_CLIENTS = 16;
/** A browser that has not answered one ping by the next is gone without having said so, and is dropped. */
const DEFAULT_PING_MS = 30_000;

/** The operator name from the query, or undefined when it is empty, too long or holds control characters. */
function sanitizeOperator(raw: string | null): string | undefined {
  if (raw === null || /[\u0000-\u001f\u007f-\u009f]/.test(raw)) return undefined;
  const name = raw.trim();
  return name.length >= 1 && name.length <= OPERATOR_MAX ? name : undefined;
}

/** A browser sends `Origin`; if it names another host than the one it asked for, a foreign page is driving it. */
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true; // not a browser (curl, a test client)
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/** Answers an upgrade with a bare status line. The socket is closed once the line is flushed, never before (a reset would drop it). */
function refuse(socket: Duplex, status: string): void {
  socket.on('error', () => {});
  socket.once('finish', () => socket.destroy());
  setTimeout(() => socket.destroy(), 1000).unref(); // a peer that never reads must not hold the socket
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** The login POST carries `{"pin":"..."}`; a PIN is at most 64 characters, so 1 KiB is generous. */
const MAX_LOGIN_BYTES = 1024;

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

/** The request body as text, `too_large` once it passes `max` bytes (reading stops there), or `aborted` when the client went away. */
function readBody(req: IncomingMessage, max: number): Promise<string | 'too_large' | 'aborted'> {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > max) return resolve('too_large');
    const chunks: Buffer[] = [];
    let size = 0;
    const done = (result: string | 'too_large' | 'aborted'): void => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onAbort);
      req.off('close', onAbort);
      resolve(result);
    };
    const onData = (chunk: Buffer): void => {
      size += chunk.length;
      if (size > max) {
        req.pause(); // stop reading; the 413 closes the connection
        return done('too_large');
      }
      chunks.push(chunk);
    };
    const onEnd = (): void => done(Buffer.concat(chunks).toString('utf8'));
    const onAbort = (): void => done('aborted');
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onAbort);
    req.on('close', onAbort);
  });
}

/** True for `application/json` with or without parameters (`; charset=utf-8`). */
function isJson(contentType: string | undefined): boolean {
  return (contentType ?? '').split(';', 1)[0]!.trim().toLowerCase() === 'application/json';
}

/**
 * `/api/app-status` (public), `/api/app-login` and `/api/app-logout`. Resolves `true` when it answered. The login and logout
 * routes exist only while the app PIN is on; otherwise they fall through (to the 404 they always were).
 */
async function handleAppRoute(app: AppAuth, allowedHosts: string[], req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
  const isStatus = path === '/api/app-status';
  const isLogin = app.enabled && path === '/api/app-login';
  const isLogout = app.enabled && path === '/api/app-logout';
  if (!isStatus && !isLogin && !isLogout) return false;

  if (!hostAllowed(req.headers.host, allowedHosts)) {
    sendJson(res, 403, { error: 'forbidden' });
    return true;
  }
  if (isStatus) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
    } else if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end();
    } else {
      sendJson(res, 200, { enabled: app.enabled, locked: app.enabled && !app.isAuthed(req.headers.cookie) });
    }
    return true;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    return true;
  }
  if (!sameOrigin(req)) {
    sendJson(res, 403, { error: 'forbidden' });
    return true;
  }
  if (isLogout) {
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': app.logout(req.headers.cookie) });
    return true;
  }

  if (!isJson(req.headers['content-type'])) {
    sendJson(res, 415, { error: 'unsupported_media_type' });
    return true;
  }
  const body = await readBody(req, MAX_LOGIN_BYTES);
  if (body === 'aborted') return true;
  if (body === 'too_large') {
    sendJson(res, 413, { error: 'payload_too_large' }, { Connection: 'close' });
    setTimeout(() => req.socket.destroy(), 2000).unref(); // the body is not read; do not hold the socket for a peer that keeps sending
    return true;
  }
  let pin: unknown;
  try {
    const parsed: unknown = JSON.parse(body);
    pin = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).pin : undefined;
  } catch {
    pin = undefined;
  }
  if (typeof pin !== 'string') {
    sendJson(res, 400, { error: 'bad_request' });
    return true;
  }
  const result = app.login(pin);
  if (result.ok) sendJson(res, 200, { ok: true }, { 'Set-Cookie': result.setCookie });
  else if (result.reason === 'locked_out') sendJson(res, 429, { error: 'locked_out' }, { 'Retry-After': String(result.retryAfterSec ?? 30) });
  else sendJson(res, 401, { error: 'wrong_pin' });
  return true;
}

export async function startServer(
  cfg: WebConfig,
  connect?: ConnectRoastd,
): Promise<{ port: number; close(): Promise<void> }> {
  const link: ConnectRoastd = connect ?? ((hello) => RoastdClient.connect(cfg.socketPath, hello));
  const pins = new PinStore(cfg.pinFile); // one store: a lock-out holds for every connection
  const bridges = new Set<() => void>(); // live bridges' status pushes: a PIN change re-locks every tab and tells it so
  const serveStatic = createStaticHandler(cfg.staticDir);
  const app = createAppAuth(cfg.appPin); // one guard: its lock-out and sessions hold for every request
  const exportApi = createExportHandler(link, {
    allowedHosts: cfg.allowedHosts,
    isAuthed: app.enabled ? (req) => app.isAuthed(req.headers.cookie) : undefined,
  });
  const voiceApi = createVoiceHandler(new VoiceStore({ dir: cfg.voicesDir, url: cfg.voicesUrl, ...(cfg.voicePacks && { packs: cfg.voicePacks }) }), {
    allowedHosts: cfg.allowedHosts,
    isAuthed: (req) => app.isAuthed(req.headers.cookie),
    sameOrigin,
  });
  const maxClients = cfg.maxClients ?? DEFAULT_MAX_CLIENTS;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });
  const unanswered = new WeakSet<object>(); // pinged, no pong yet

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? '/').split(/[?#]/, 1)[0];
    if (path === '/api/health' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : '{"ok":true}');
      return;
    }
    handleAppRoute(app, cfg.allowedHosts, req, res, path ?? '/')
      .then((handled) => handled || voiceApi(req, res))
      .then((handled) => handled || exportApi(req, res))
      .then((handled) => (handled ? undefined : serveStatic(req, res)))
      .catch(() => {
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      });
  });

  http.on('upgrade', (req, socket, head) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      return refuse(socket, '400 Bad Request');
    }
    if (url.pathname !== '/ws') return refuse(socket, '404 Not Found');
    if (!hostAllowed(req.headers.host, cfg.allowedHosts) || !sameOrigin(req)) return refuse(socket, '403 Forbidden');
    // The whole-app PIN comes before the client cap and before roastd is contacted: a stranger takes no slot and costs nothing.
    if (!app.isAuthed(req.headers.cookie)) return refuse(socket, '401 Unauthorized');
    // After the cheap Host/Origin checks, so a refused foreign page takes no slot; before roastd is contacted.
    if (wss.clients.size >= maxClients) return refuse(socket, '503 Service Unavailable');
    const operator = sanitizeOperator(url.searchParams.get('operator'));
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('pong', () => unanswered.delete(ws));
      attachBridge(ws, link, operator, cfg.socketPath, pins, bridges);
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(cfg.port, cfg.host, () => {
      http.off('error', reject);
      resolve();
    });
  });

  // A tablet that sleeps or leaves the Wi-Fi never closes its socket: it would keep its place and its link to roastd.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (unanswered.has(ws)) ws.terminate();
      else {
        unanswered.add(ws);
        ws.ping();
      }
    }
  }, cfg.pingMs ?? DEFAULT_PING_MS);
  heartbeat.unref();

  return {
    port: (http.address() as AddressInfo).port,
    close: async () => {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
