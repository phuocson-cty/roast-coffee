import type { IncomingMessage, ServerResponse } from 'node:http';
import type { BatchData } from '@roast/protocol';
import { batchCsv, batchJson, batchPng, batchTitle } from '@roast/export';
import type { ConnectRoastd, RoastdLink } from './bridge.js';
import { hostAllowed } from './hostCheck.js';

const ROUTE = /^\/api\/batches\/([^/]+)\/export\.(csv|json|png)$/;
const ID = /^[A-Za-z0-9._-]{1,64}$/;
const DEFAULT_MAX_PNG = 2;
/** Every export costs roastd a hello, a full snapshot and a get_batch, and needs no login: only a few at a time. */
const DEFAULT_MAX_EXPORTS = 4;
/** A roastd that accepts the connection but never answers must not hold a request forever. */
const DEFAULT_TIMEOUT_MS = 10_000;

const TYPES = {
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
  png: 'image/png',
} as const;

type Format = keyof typeof TYPES;

/** roastd answered the request with an error code (as opposed to not answering at all). */
class RoastdRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function sendError(res: ServerResponse, status: number, error: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': TYPES.json, 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify({ error }));
}

/**
 * The batch from roastd: `null` for an unknown id; rejects when roastd cannot be reached, answers badly or does not answer
 * within `timeoutMs`. No link outlives the call: on a timeout the open link is closed, and a link that connects later closes itself.
 */
async function fetchBatch(connect: ConnectRoastd, id: string, timeoutMs: number): Promise<BatchData | null> {
  let timer: NodeJS.Timeout | undefined;
  let link: RoastdLink | undefined;
  let timedOut = false;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      link?.close();
      reject(new Error('roastd did not answer'));
    }, timeoutMs);
  });
  const run = (async () => {
    const opened = await connect({ client: 'roast-web', user: 'web' });
    link = opened;
    if (timedOut) {
      opened.close(); // connected after the request gave up
      throw new Error('roastd did not answer');
    }
    try {
      const r = await opened.send({ cmd: 'get_batch', batchId: id });
      if (!r.ok) {
        if (r.code === 'NOT_FOUND') return null;
        throw new RoastdRefused(r.code, `${r.code}: ${r.message}`);
      }
      const b = r.value as BatchData | undefined;
      if (typeof b !== 'object' || b === null || typeof b.meta !== 'object' || b.meta === null || !Array.isArray(b.samples)) {
        throw new Error('roastd sent a malformed batch');
      }
      return b;
    } finally {
      opened.close();
    }
  })();
  run.catch(() => {}); // when the timeout wins, a later failure of `run` is not unhandled
  try {
    return await Promise.race([run, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Handles every `/api/*` request except `/api/health` (the server answers that first): the batch downloads
 * `GET|HEAD /api/batches/:id/export.{csv,json,png}` and a JSON 404 for any other `/api/*` path.
 * With `isAuthed` (the whole-app PIN is on), `/api/batches/*` answers 401 `unauthorized` to a request it rejects, before roastd is contacted.
 * Resolves `true` when it handled the request, `false` for a path outside `/api/` (left to the static files).
 * Each request opens one link to roastd, asks for the batch and closes the link; at most `maxExports` (4) run at once, a png
 * counts against `maxPng` too, and the rest get 503 `busy` before roastd is contacted.
 */
export function createExportHandler(
  connect: ConnectRoastd,
  opts: { allowedHosts: string[]; isAuthed?: (req: IncomingMessage) => boolean; timeZone?: string; maxPng?: number; maxExports?: number; timeoutMs?: number },
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  const timeZone = opts.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const maxPng = opts.maxPng ?? DEFAULT_MAX_PNG;
  const maxExports = opts.maxExports ?? DEFAULT_MAX_EXPORTS;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let inFlight = 0; // every format, from the request's arrival to its response
  let pngInFlight = 0; // from the request's arrival to its response: the render itself is synchronous

  return async (req, res) => {
    const path = (req.url ?? '/').split(/[?#]/, 1)[0] ?? '/';
    if (!path.startsWith('/api/')) return false;

    if (!hostAllowed(req.headers.host, opts.allowedHosts)) {
      sendError(res, 403, 'forbidden');
      return true;
    }
    // The whole-app PIN: before the route is even parsed, so a stranger learns nothing and costs roastd nothing.
    if (opts.isAuthed && path.startsWith('/api/batches/') && !opts.isAuthed(req)) {
      sendError(res, 401, 'unauthorized');
      return true;
    }
    const m = ROUTE.exec(path);
    if (!m) {
      sendError(res, 404, 'not_found');
      return true;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendError(res, 405, 'method_not_allowed', { Allow: 'GET, HEAD' });
      return true;
    }
    let id: string;
    try {
      id = decodeURIComponent(m[1]!);
    } catch {
      sendError(res, 400, 'bad_request');
      return true;
    }
    if (!ID.test(id)) {
      sendError(res, 400, 'bad_request');
      return true;
    }
    const format = m[2] as Format;

    // Cheap rejects above took no slot; from here on a request costs roastd a link and a snapshot.
    if (inFlight >= maxExports || (format === 'png' && pngInFlight >= maxPng)) {
      sendError(res, 503, 'busy', { 'Retry-After': '2' });
      return true;
    }
    inFlight++;
    if (format === 'png') pngInFlight++;
    try {
      let batch: BatchData | null;
      try {
        batch = await fetchBatch(connect, id, timeoutMs);
      } catch (err) {
        if (err instanceof RoastdRefused && err.code === 'BAD_REQUEST') sendError(res, 400, 'bad_request');
        else sendError(res, 502, 'roastd_unreachable');
        return true;
      }
      if (batch === null) {
        sendError(res, 404, 'not_found');
        return true;
      }
      if (batch.meta.status === 'roasting') {
        sendError(res, 409, 'batch_roasting');
        return true;
      }
      let body: Buffer;
      try {
        body =
          format === 'csv'
            ? Buffer.from(batchCsv(batch, timeZone), 'utf8')
            : format === 'json'
              ? Buffer.from(batchJson(batch), 'utf8')
              : batchPng(batch, timeZone, batchTitle(batch, timeZone));
      } catch (err) {
        console.error(`export of batch ${id} failed: ${err instanceof Error ? err.message : String(err)}`);
        sendError(res, 500, 'export_failed');
        return true;
      }
      res.writeHead(200, {
        'Content-Type': TYPES[format],
        'Content-Length': String(body.length),
        'Content-Disposition': `attachment; filename="${id}.${format}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    } finally {
      inFlight--;
      if (format === 'png') pngInFlight--;
    }
  };
}
