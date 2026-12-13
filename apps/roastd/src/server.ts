import { chmodSync, existsSync, unlinkSync } from 'node:fs';
import { createConnection, createServer, type Socket } from 'node:net';
import {
  encode,
  LineDecoder,
  LineTooLongError,
  parseClientMessage,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from '@roast/protocol';
import type { Roastd } from './daemon.js';
import { isPipePath } from './paths.js';

export interface ServerHandle {
  close(): Promise<void>;
  clientCount(): number;
}

interface Conn {
  socket: Socket;
  decoder: LineDecoder;
  hello: Extract<ClientMessage, { type: 'hello' }> | null;
  operator: string | null;
  helloTimer: NodeJS.Timeout | null;
  /** Bytes of direct replies (snapshot, results) written but not yet flushed. */
  replyBytes: number;
}

const VERSION = '0.1.0';

/** True when something accepts connections on socketPath; a refused connection or a stale socket file is false. */
export function isRoastdRunning(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createConnection(socketPath);
    const done = (answered: boolean) => {
      probe.destroy();
      resolve(answered);
    };
    probe.once('connect', () => done(true));
    probe.once('error', () => done(false));
  });
}

/**
 * Unix-socket (or Windows named-pipe) server speaking newline-delimited JSON.
 * Commands from all clients run one at a time in arrival order, so two clients
 * pressing Drop together get exactly one DROP.
 */
export async function startServer(
  daemon: Roastd,
  socketPath: string,
  opts: { helloTimeoutMs?: number; maxBufferedBytes?: number } = {},
): Promise<ServerHandle> {
  const helloTimeoutMs = opts.helloTimeoutMs ?? 5000;
  const maxBufferedBytes = opts.maxBufferedBytes ?? 1024 * 1024;
  const pipe = isPipePath(socketPath);
  if ((pipe || existsSync(socketPath)) && (await isRoastdRunning(socketPath))) {
    throw new Error(`roastd is already running (socket ${socketPath})`);
  }
  const conns = new Set<Conn>();
  let queue: Promise<void> = Promise.resolve();

  /** Direct reply: always written in full; its bytes are exempt from the broadcast cap until flushed. */
  const send = (c: Conn, msg: ServerMessage) => {
    if (c.socket.destroyed) return;
    const data = encode(msg);
    const bytes = Buffer.byteLength(data);
    c.replyBytes += bytes;
    c.socket.write(data, () => {
      c.replyBytes -= bytes;
    });
  };
  const closeWith = (c: Conn, msg: ServerMessage) => {
    send(c, msg);
    c.socket.end();
    setTimeout(() => c.socket.destroy(), 1000).unref();
  };
  const broadcast = (msg: ServerMessage) => {
    for (const c of conns) {
      if (!c.hello || c.socket.destroyed) continue;
      // Back-pressure guard for slow clients: broadcasts only. Direct replies (welcome, snapshot,
      // result, error) are written in full however large, or a long batch would lock clients out.
      if (c.socket.writableLength - c.replyBytes > maxBufferedBytes) {
        c.socket.destroy();
        continue;
      }
      c.socket.write(encode(msg));
    }
  };

  const handleLine = (c: Conn, line: string) => {
    const parsed = parseClientMessage(line);
    if (!parsed.ok) {
      if (parsed.id !== undefined) {
        send(c, { type: 'result', id: parsed.id, ok: false, code: 'BAD_REQUEST', message: parsed.message });
      } else {
        send(c, { type: 'error', code: 'BAD_REQUEST', message: parsed.message });
      }
      return;
    }
    const msg = parsed.msg;
    if (msg.type === 'hello') {
      if (c.hello) return send(c, { type: 'error', code: 'BAD_REQUEST', message: 'already said hello' });
      if (msg.protocolVersion !== PROTOCOL_VERSION) {
        return closeWith(c, {
          type: 'error',
          code: 'PROTOCOL_VERSION',
          message: `server speaks protocol ${PROTOCOL_VERSION}, client sent ${msg.protocolVersion}`,
        });
      }
      if (c.helloTimer) clearTimeout(c.helloTimer);
      c.helloTimer = null;
      c.hello = msg;
      c.operator = msg.operator ?? null;
      send(c, { type: 'welcome', protocolVersion: PROTOCOL_VERSION, server: 'roastd', version: VERSION });
      send(c, { type: 'snapshot', snapshot: daemon.snapshot() });
      return;
    }
    if (!c.hello) return send(c, { type: 'error', code: 'BAD_REQUEST', message: 'send hello first' });
    const { id, body } = msg;
    const source = c.operator ?? (c.hello.user || c.hello.client);
    const reply = (r: Awaited<ReturnType<Roastd['handle']>>) =>
      send(
        c,
        r.ok
          ? { type: 'result', id, ok: true, data: r.value }
          : { type: 'result', id, ok: false, code: r.code, message: r.message, ...(r.reason && { reason: r.reason }) },
      );
    if (body.cmd === 'test_email') {
      // Beside the queue: it can take 45 s and touches neither the engine nor the store, so a
      // Charge, mark or Drop pressed meanwhile must not wait behind it (the daemon stamps the time when it runs).
      void daemon.handle(body, source).then(reply);
      return;
    }
    queue = queue.then(async () => {
      reply(await daemon.handle(body, source));
    });
  };

  const server = createServer((socket) => {
    const c: Conn = { socket, decoder: new LineDecoder(), hello: null, operator: null, helloTimer: null, replyBytes: 0 };
    conns.add(c);
    c.helloTimer = setTimeout(() => {
      if (!c.hello) closeWith(c, { type: 'error', code: 'HELLO_TIMEOUT', message: `no hello within ${helloTimeoutMs} ms` });
    }, helloTimeoutMs);
    socket.on('data', (chunk) => {
      let lines: string[];
      try {
        lines = c.decoder.push(chunk);
      } catch (err) {
        if (err instanceof LineTooLongError) return closeWith(c, { type: 'error', code: 'LINE_TOO_LONG', message: err.message });
        throw err;
      }
      for (const line of lines) handleLine(c, line);
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      if (c.helloTimer) clearTimeout(c.helloTimer);
      conns.delete(c);
    });
  });

  const onTick = (m: ServerMessage) => broadcast(m);
  daemon.on('tick', onTick).on('event', onTick).on('state', onTick).on('snapshot', onTick).on('email_status', onTick);

  if (!pipe && existsSync(socketPath)) unlinkSync(socketPath);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => {
      server.off('error', reject);
      resolve();
    });
  });
  if (!pipe) chmodSync(socketPath, 0o660);

  return {
    clientCount: () => conns.size,
    close: async () => {
      daemon.off('tick', onTick).off('event', onTick).off('state', onTick).off('snapshot', onTick).off('email_status', onTick);
      for (const c of conns) c.socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (!pipe && existsSync(socketPath)) unlinkSync(socketPath);
    },
  };
}
