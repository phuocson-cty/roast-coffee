import type { IncomingMessage, ServerResponse } from 'node:http';
import { hostAllowed } from './hostCheck.js';
import type { VoiceStore } from './voicePacks.js';

const ROUTE = /^\/api\/voices(?:\/([A-Za-z0-9-]{1,16})(\/clips)?)?$/;

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

/**
 * The voices of the spoken announcements: `GET /api/voices` lists them, `PUT /api/voices/:lang` downloads one to this machine
 * and answers when it is there, `DELETE /api/voices/:lang` removes it, `GET /api/voices/:lang/clips` is its sound.
 * They need the whole-app PIN when it is on, not the Settings PIN: the only files that can come here are the catalog's own.
 * Resolves `true` when it answered.
 */
export function createVoiceHandler(
  store: VoiceStore,
  opts: { allowedHosts: string[]; isAuthed: (req: IncomingMessage) => boolean; sameOrigin: (req: IncomingMessage) => boolean },
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  return async (req, res) => {
    const m = ROUTE.exec((req.url ?? '/').split(/[?#]/, 1)[0] ?? '/');
    if (!m) return false;
    const [, lang, clips] = m;
    const reading = req.method === 'GET' || req.method === 'HEAD';
    const done = (status: number, body: unknown, headers?: Record<string, string>): true => {
      sendJson(res, status, body, headers);
      return true;
    };

    if (!hostAllowed(req.headers.host, opts.allowedHosts) || (!reading && !opts.sameOrigin(req))) return done(403, { error: 'forbidden' });
    if (!opts.isAuthed(req)) return done(401, { error: 'unauthorized' });

    if (lang === undefined) {
      return reading ? done(200, { voices: await store.list() }) : done(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
    }
    const pack = store.pack(lang);
    if (!pack) return done(404, { error: 'not_found' });

    if (clips !== undefined) {
      if (!reading) return done(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
      const body = await store.read(lang);
      if (!body) return done(404, { error: 'not_installed' });
      const headers = { ETag: `"${pack.sha256}"`, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
      if (req.headers['if-none-match'] === headers.ETag) {
        res.writeHead(304, headers).end();
        return true;
      }
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Encoding': 'gzip', // stored compressed, sent as it is
        'Content-Length': String(body.length),
      });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    }

    if (req.method === 'PUT') {
      try {
        await store.install(lang);
      } catch (err) {
        console.error(`voice ${lang}: ${err instanceof Error ? err.message : String(err)}`);
        return done(502, { error: 'download_failed' });
      }
      return done(200, { voices: await store.list() });
    }
    if (req.method === 'DELETE') {
      await store.remove(lang);
      return done(200, { voices: await store.list() });
    }
    return done(405, { error: 'method_not_allowed' }, { Allow: 'PUT, DELETE' });
  };
}
