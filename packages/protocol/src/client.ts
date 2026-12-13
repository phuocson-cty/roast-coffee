import { EventEmitter } from 'node:events';
import { createConnection, type Socket } from 'node:net';
import type { Result } from '@roast/core';
import { encode, LineDecoder } from './framing.js';
import { PROTOCOL_VERSION, type Command, type ServerMessage, type Snapshot } from './messages.js';

type Pending = { resolve: (r: Result<unknown>) => void; reject: (e: Error) => void };

/** Messages kept for a first onAny listener; the oldest are dropped past this, so a client that never calls onAny cannot grow without bound. */
const MAX_BUFFERED = 1000;

/** Client for the roastd socket; used by the CLI and roast-web. */
export class RoastdClient extends EventEmitter {
  private seq = 0;
  private readonly pending = new Map<string, Pending>();
  private closed = false;
  private readonly anyListeners: Array<(m: ServerMessage) => void> = [];
  private anyBuffer: ServerMessage[] | null = [];

  private constructor(
    private readonly socket: Socket,
    readonly snapshot: Snapshot,
  ) {
    super();
  }

  static connect(
    socketPath: string,
    hello: { client: string; user: string; operator?: string },
  ): Promise<RoastdClient> {
    return new Promise((resolve, reject) => {
      const socket = createConnection(socketPath);
      const decoder = new LineDecoder(64 * 1024 * 1024);
      let client: RoastdClient | null = null;
      let welcomed = false;
      const early: ServerMessage[] = [];

      const fail = (err: Error) => {
        if (client) return;
        socket.destroy();
        reject(err);
      };

      socket.on('connect', () => {
        socket.write(encode({ type: 'hello', protocolVersion: PROTOCOL_VERSION, ...hello }));
      });
      socket.on('data', (chunk) => {
        let lines: string[];
        try {
          lines = decoder.push(chunk);
        } catch (err) {
          return fail(err as Error);
        }
        for (const line of lines) {
          const msg = JSON.parse(line) as ServerMessage;
          if (client) {
            client.dispatch(msg);
          } else if (msg.type === 'error') {
            fail(Object.assign(new Error(`${msg.code}: ${msg.message}`), { code: msg.code }));
          } else if (msg.type === 'welcome') {
            welcomed = true;
          } else if (msg.type === 'snapshot' && welcomed) {
            client = new RoastdClient(socket, msg.snapshot);
            resolve(client);
            for (const m of early.splice(0)) client.dispatch(m);
          } else {
            early.push(msg);
          }
        }
      });
      socket.on('error', (err) => fail(err));
      socket.on('close', () => {
        if (client) client.onClose();
        else fail(new Error('connection closed before snapshot'));
      });
    });
  }

  private dispatch(msg: ServerMessage): void {
    if (msg.type === 'result') {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      p.resolve(msg.ok ? { ok: true, value: msg.data } : { ok: false, code: msg.code, message: msg.message, ...(msg.reason && { reason: msg.reason }) });
      return;
    }
    if (this.anyBuffer) {
      this.anyBuffer.push(msg);
      if (this.anyBuffer.length > MAX_BUFFERED) this.anyBuffer.shift();
    } else {
      for (const fn of this.anyListeners) fn(msg);
    }
    // An unhandled 'error' event would throw; server-side errors are informational for clients without a listener.
    if (msg.type === 'error' && this.listenerCount('error') === 0) return;
    this.emit(msg.type, msg);
  }

  private onClose(): void {
    this.closed = true;
    for (const p of this.pending.values()) p.reject(new Error('connection to roastd closed'));
    this.pending.clear();
    this.emit('close');
  }

  send(body: Command): Promise<Result<unknown>> {
    if (this.closed) return Promise.reject(new Error('connection to roastd closed'));
    const id = String(++this.seq);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.write(encode({ type: 'cmd', id, body }));
    });
  }

  /**
   * Every pushed message except `result` and `welcome` (including `snapshot` and `error`), in arrival order.
   * Messages that arrived before the first listener are replayed to it, in order, when it registers.
   */
  onAny(fn: (m: ServerMessage) => void): void {
    this.anyListeners.push(fn);
    const buffered = this.anyBuffer;
    if (!buffered) return;
    this.anyBuffer = null;
    for (const m of buffered) fn(m);
  }

  override on(ev: 'tick' | 'event' | 'state' | 'snapshot' | 'error' | 'close', fn: (m: any) => void): this {
    return super.on(ev, fn);
  }

  close(): void {
    this.socket.end();
    this.socket.destroy();
  }
}
