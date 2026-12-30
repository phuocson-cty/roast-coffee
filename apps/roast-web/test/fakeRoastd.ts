import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ErrorCode, FailureReason } from '@roast/core';
import {
  encode,
  LineDecoder,
  parseClientMessage,
  PROTOCOL_VERSION,
  type Command,
  type ServerMessage,
  type Snapshot,
} from '@roast/protocol';

type Reply = { ok: true; data?: unknown } | { ok: false; code: ErrorCode; message: string; reason?: FailureReason };
type Answer = Reply | Promise<Reply>;

export interface FakeRoastd {
  path: string;
  hellos: Array<Record<string, unknown>>;
  cmds: Command[];
  /** Open connections right now. */
  connections(): number;
  /** Broadcasts to every connection. */
  push(msg: ServerMessage): void;
  /** Sets how commands are answered; the default is success. */
  reply(fn: (c: Command) => Answer): void;
  /** Closes every connection from the roastd side. */
  dropAll(): void;
  stop(): Promise<void>;
}

/** An idle, set-up roaster. */
export function makeSnapshot(over: Partial<Snapshot> = {}): Snapshot {
  return {
    state: 'IDLE',
    phase: 'IDLE',
    device: { status: 'ok', driver: 'fake', profile: 'fake', port: '/dev/fake', lastReadingAt: 0 },
    batch: null,
    samples: [],
    events: [],
    preview: [],
    overlay: null,
    defaults: { lot: '', weightKg: 15, species: null },
    clockSynced: true,
    locale: 'vi',
    setupComplete: true,
    email: { ready: false, defaultTo: null, queued: 0 },
    summary: null,
    channels: [],
    firstCrackC: null,
    dryEndC: 150,
    warnings: [],
    ...over,
  };
}

let counter = 0;

function uniquePath(): string {
  const name = `roast-web-test-${process.pid}-${++counter}`;
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tmpdir(), `${name}.sock`);
}

/** A roastd stand-in that speaks the real socket protocol: hello -> welcome + snapshot, cmd -> result. */
export async function startFakeRoastd(opts: { snapshotDelayMs?: number } = {}): Promise<FakeRoastd> {
  const path = uniquePath();
  const hellos: Array<Record<string, unknown>> = [];
  const cmds: Command[] = [];
  const sockets = new Set<Socket>();
  let answer: (c: Command) => Answer = () => ({ ok: true });

  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    const decoder = new LineDecoder();
    socket.on('data', (chunk) => {
      for (const line of decoder.push(chunk)) {
        const parsed = parseClientMessage(line);
        if (parsed.ok && parsed.msg.type === 'cmd') {
          cmds.push(parsed.msg.body);
          const id = parsed.msg.id;
          const write = (r: Reply): void => {
            if (socket.destroyed) return;
            socket.write(encode(r.ok ? { type: 'result', id, ok: true, data: r.data } : { type: 'result', id, ...r }));
          };
          const r = answer(parsed.msg.body);
          if (r instanceof Promise) void r.then(write); // a reply that waits (or never comes)
          else write(r);
          continue;
        }
        if (parsed.ok && parsed.msg.type === 'hello' && parsed.msg.protocolVersion === PROTOCOL_VERSION) {
          hellos.push(parsed.msg);
          socket.write(encode({ type: 'welcome', protocolVersion: PROTOCOL_VERSION, server: 'roastd', version: 'test' }));
          const snapshot = encode({ type: 'snapshot', snapshot: makeSnapshot() });
          if (opts.snapshotDelayMs === undefined) socket.write(snapshot);
          else setTimeout(() => socket.destroyed || socket.write(snapshot), opts.snapshotDelayMs);
        }
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(path, resolve);
  });

  return {
    path,
    hellos,
    cmds,
    connections: () => sockets.size,
    push: (msg) => {
      for (const s of sockets) s.write(encode(msg));
    },
    reply: (fn) => {
      answer = fn;
    },
    dropAll: () => {
      for (const s of sockets) s.destroy();
    },
    stop: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
