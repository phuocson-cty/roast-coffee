import type { Result } from '@roast/core';
import type { Command, ServerMessage } from '@roast/protocol/browser';
import { NO_PIN, pinFromData, type BridgeOpFn, type PinState } from '../app/pinModel';
import { bridgeFrame, isStale, nextDelay, PendingResults, STALE_AFTER_MS, WATCHDOG_INTERVAL_MS, type BridgeMessage } from './socket';

/** What this needs of a WebSocket. */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

const OPEN = 1;

export interface ConnectionDeps {
  /** A new socket to the web server. */
  open: () => SocketLike;
  /** The words for "not connected", in the screen's language at the time. */
  notConnected: () => string;
  /** A push from roastd. */
  onServer: (m: ServerMessage) => void;
  /** An error the server sent that answers no command. */
  onError: (message: string) => void;
  /** The web server cannot reach roastd (the message), or can again (null). */
  onBridgeError: (message: string | null) => void;
  onPin: (p: PinState) => void;
  onOpen: () => void;
  /** The socket is gone; `error` is what the web server last said about roastd. */
  onLost: (error: string | null) => void;
  /** The socket never opened: most likely the app PIN refused it. No new try is planned; the caller decides. */
  onRefused: () => void;
}

function parseFrame(data: unknown): BridgeMessage | null {
  if (typeof data !== 'string') return null;
  try {
    const m: unknown = JSON.parse(data);
    if (typeof m === 'object' && m !== null && typeof (m as { type?: unknown }).type === 'string') return m as BridgeMessage;
  } catch {
    // not JSON: ignore the frame
  }
  return null;
}

/**
 * The browser's link to the web server: one socket at a time, reconnecting with backoff, dropped when silent, with the
 * commands waiting on it and the e-mail PIN's state. Nothing is queued while it is down.
 */
export class Connection {
  private socket: SocketLike | null = null;
  private readonly pending = new PendingResults();
  private readonly opened = new WeakSet<SocketLike>();
  private nextId = 0;
  private attempt = 0;
  private bridgeError: string | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private _pin: PinState = NO_PIN;

  constructor(private readonly deps: ConnectionDeps) {}

  /** Already current when a command's result arrives, which a render snapshot is not. */
  get pin(): PinState {
    return this._pin;
  }

  start(): void {
    this.retry = null;
    const socket = this.deps.open();
    this.socket = socket;

    // Frames, the 1 Hz tick above all, prove the link lives; a socket that goes quiet without closing is dropped here.
    let lastFrameAt = performance.now();
    this.stopWatchdog();
    this.watchdog = setInterval(() => {
      if (socket.readyState === OPEN && isStale(lastFrameAt, performance.now(), STALE_AFTER_MS)) this.lose(socket);
    }, WATCHDOG_INTERVAL_MS);

    socket.onmessage = (ev) => {
      if (this.stopped || this.socket !== socket) return;
      lastFrameAt = performance.now();
      const msg = parseFrame(ev.data);
      if (msg !== null) this.receive(msg);
    };
    socket.onopen = () => {
      this.opened.add(socket);
      this.deps.onOpen();
    };
    socket.onclose = () => this.lose(socket);
  }

  /** The end of this connection: whoever waits is told, and it does not come back. */
  stop(): void {
    this.stopped = true;
    this.stopWatchdog();
    if (this.retry !== null) clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.pending.failAll(this.deps.notConnected());
  }

  /** Runs one command on roastd; resolves with its result, or a failure when the socket is not open. */
  send(c: Command): Promise<Result<unknown>> {
    return this.request((id) => ({ type: 'cmd', id, body: c }));
  }

  /** Runs one of the web server's own PIN operations. The PIN travels only in this frame. */
  readonly bridgeOp: BridgeOpFn = async (op, args) => {
    const r = await this.request((id) => bridgeFrame(id, op, args));
    if (r.ok) {
      const next = pinFromData(r.value);
      if (next !== null) this.setPin(next); // the push that follows says the same; this closes the gap before it lands
    }
    return r;
  };

  /** Sends one frame with a fresh id and waits for the `result` under that id. */
  private request(frame: (id: string) => object): Promise<Result<unknown>> {
    const notConnected: Result<unknown> = { ok: false, code: 'INTERNAL', message: this.deps.notConnected() };
    const socket = this.socket;
    if (socket === null || socket.readyState !== OPEN) return Promise.resolve(notConnected);
    this.nextId += 1;
    const id = String(this.nextId);
    const answer = this.pending.add(id);
    try {
      socket.send(JSON.stringify(frame(id)));
    } catch {
      this.pending.settle(id, notConnected);
    }
    return answer;
  }

  private receive(msg: BridgeMessage): void {
    switch (msg.type) {
      case 'result':
        // The lock was lost (the bridge answers pin_required): the next e-mail asks for the PIN again.
        if (!msg.ok && msg.message === 'pin_required' && this._pin.unlocked) this.setPin({ ...this._pin, unlocked: false });
        this.pending.settle(msg.id, msg.ok ? { ok: true, value: msg.data } : { ok: false, code: msg.code, message: msg.message, ...(msg.reason && { reason: msg.reason }) });
        return;
      case 'bridge_status':
        this.setPin({ set: msg.pinSet === true, unlocked: msg.unlocked === true });
        return;
      case 'bridge_error':
        this.bridgeError = msg.message;
        this.deps.onBridgeError(msg.message);
        return;
      case 'error':
        this.deps.onError(msg.message);
        return;
      case 'snapshot':
        this.attempt = 0;
        this.bridgeError = null;
        this.deps.onBridgeError(null);
        this.deps.onServer(msg);
        return;
      case 'tick':
      case 'event':
      case 'state':
      case 'email_status':
        this.deps.onServer(msg);
        return;
      default:
        return; // welcome: roastd's hello is answered by the bridge
    }
  }

  /** The socket is gone, whether the browser said so (onclose) or the watchdog decided it: say so and plan the next try. */
  private lose(socket: SocketLike): void {
    if (this.stopped || this.socket !== socket) return;
    this.stopWatchdog();
    this.socket = null;
    try {
      socket.close(); // its own onclose then finds this.socket moved on and does nothing
    } catch {
      // already closed
    }
    this.setPin(NO_PIN); // the next connection starts locked; the bridge says so again after its snapshot
    this.pending.failAll(this.deps.notConnected());
    this.deps.onLost(this.bridgeError);
    if (!this.opened.has(socket)) {
      this.deps.onRefused();
      return;
    }
    this.retry = setTimeout(() => this.start(), nextDelay(this.attempt));
    this.attempt += 1;
  }

  private setPin(p: PinState): void {
    this._pin = p; // first, so whoever runs next (a settled waiter) reads the new state
    this.deps.onPin(p);
  }

  private stopWatchdog(): void {
    if (this.watchdog !== null) clearInterval(this.watchdog);
    this.watchdog = null;
  }
}
