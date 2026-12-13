import type { Result } from '@roast/core';
import {
  describeConnectError,
  parseClientMessage,
  PIN_GATED_COMMANDS,
  type Command,
  type ServerMessage,
  type Snapshot,
} from '@roast/protocol';
import type { WebSocket } from 'ws';
import type { PinResult, PinStore } from './pin.js';

/** What the browser receives: roastd's pushes plus the bridge's own failure notice and PIN status. */
export type BridgeMessage =
  | ServerMessage
  | { type: 'bridge_error'; message: string }
  | { type: 'bridge_status'; pinSet: boolean; unlocked: boolean };

/** The part of `RoastdClient` the bridge uses; tests could supply an in-memory one. */
export interface RoastdLink {
  snapshot: Snapshot;
  send(c: Command): Promise<Result<unknown>>;
  onAny(fn: (m: ServerMessage) => void): void;
  on(ev: 'close', fn: () => void): unknown;
  close(): void;
}

export type ConnectRoastd = (hello: { client: string; user: string; operator?: string }) => Promise<RoastdLink>;

/** The same limit as the `id` of a protocol `cmd` frame. */
const MAX_ID_LENGTH = 64;

/** The bridge's own frames, as the browser sends them. */
type BridgeOp =
  | { id: string; op: 'unlock'; pin: string }
  | { id: string; op: 'set_pin'; pin: string; current?: string }
  | { id: string; op: 'lock' };

/** `null`: not a bridge frame. `ok: false`: a bridge frame that fails its own validation (`id` when it has a usable one). */
function parseBridgeFrame(text: string): { ok: true; op: BridgeOp } | { ok: false; id?: string } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || (raw as { type?: unknown }).type !== 'bridge') return null;
  const f = raw as { id?: unknown; op?: unknown; pin?: unknown; current?: unknown };
  const id = typeof f.id === 'string' && f.id.length >= 1 && f.id.length <= MAX_ID_LENGTH ? f.id : undefined;
  if (id === undefined) return { ok: false };
  if (f.op === 'lock') return { ok: true, op: { id, op: 'lock' } };
  if (f.op === 'unlock' && typeof f.pin === 'string') return { ok: true, op: { id, op: 'unlock', pin: f.pin } };
  if (f.op === 'set_pin' && typeof f.pin === 'string' && (f.current === undefined || typeof f.current === 'string')) {
    return { ok: true, op: { id, op: 'set_pin', pin: f.pin, ...(f.current === undefined ? {} : { current: f.current }) } };
  }
  return { ok: false, id };
}

/** A browser that stops reading must not make the server queue without limit. */
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;

/**
 * Joins one browser WebSocket to one roastd connection. Roastd's pushes go to the browser as they come; the browser's
 * text frames are validated with `parseClientMessage` and only then forwarded as the commands roastd already has.
 * `{ type: 'bridge' }` frames (unlock, set_pin, lock) are the bridge's own: it answers them itself and never forwards them.
 * A connection starts locked; while locked, every command in `PIN_GATED_COMMANDS` (settings and e-mail) is refused with
 * `pin_required` and never reaches roastd. A connection is unlocked only for the PIN generation it proved, so a PIN change
 * made on one connection re-locks all the others. `peers` is the server's registry of live bridges: each adds its own
 * status push once it is ready and leaves on close, and a successful `set_pin` calls every one.
 */
export function attachBridge(
  ws: WebSocket,
  connect: ConnectRoastd,
  operator: string | undefined,
  socketPath: string,
  pins: PinStore,
  peers: Set<() => void> = new Set(),
): void {
  let browserGone = false;
  /** The PIN generation this connection proved, or null. Unlocked means it still equals `pins.generation`. */
  let unlockedGeneration: number | null = null;
  const isUnlocked = (): boolean => unlockedGeneration !== null && unlockedGeneration === pins.generation;

  const out = (msg: BridgeMessage): void => {
    if (ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      ws.close(1013, 'client too slow');
      return;
    }
    ws.send(JSON.stringify(msg));
  };

  const linkReady = connect({ client: 'roast-web', user: 'web', ...(operator ? { operator } : {}) });

  ws.on('close', () => {
    browserGone = true;
    peers.delete(pushStatus);
    linkReady.then((link) => link.close(), () => {});
  });
  ws.on('error', () => {}); // ws closes the socket itself (1009 for an oversize frame); an unhandled 'error' would throw

  // Frames that arrive before roastd answers wait on the same promise, so they run in order.
  ws.on('message', (data, isBinary) => {
    void linkReady
      .then(
        (link) => handle(link, data, isBinary),
        () => {},
      )
      .catch(() => {});
  });

  const handle = async (link: RoastdLink, data: unknown, isBinary: boolean): Promise<void> => {
    if (isBinary) return out({ type: 'error', code: 'BAD_REQUEST', message: 'binary frames are not supported' });
    const text = String(data);
    const bridgeFrame = parseBridgeFrame(text);
    if (bridgeFrame) return handleBridge(bridgeFrame);
    const parsed = parseClientMessage(text);
    if (!parsed.ok) {
      return out(
        parsed.id === undefined
          ? { type: 'error', code: 'BAD_REQUEST', message: parsed.message }
          : { type: 'result', id: parsed.id, ok: false, code: 'BAD_REQUEST', message: parsed.message },
      );
    }
    if (parsed.msg.type !== 'cmd') return; // the bridge says hello to roastd itself
    const { id, body } = parsed.msg;
    // Checked here, with no await before `link.send`, so a PIN change cannot slip between the check and the forward.
    if (PIN_GATED_COMMANDS.has(body.cmd) && !isUnlocked()) {
      return out({ type: 'result', id, ok: false, code: 'BAD_REQUEST', message: 'pin_required' });
    }
    try {
      const r = await link.send(body);
      out(
        r.ok
          ? { type: 'result', id, ok: true, data: r.value }
          : { type: 'result', id, ok: false, code: r.code, message: r.message, ...(r.reason && { reason: r.reason }) },
      );
    } catch (err) {
      out({ type: 'result', id, ok: false, code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) });
    }
  };

  function pushStatus(): void {
    out({ type: 'bridge_status', pinSet: pins.isSet(), unlocked: isUnlocked() });
  }

  /** Answers one bridge frame. The PIN is never logged, echoed or put in an error message. */
  const handleBridge = (frame: NonNullable<ReturnType<typeof parseBridgeFrame>>): void => {
    if (!frame.ok) {
      return out(
        frame.id === undefined
          ? { type: 'error', code: 'BAD_REQUEST', message: 'bad_frame' }
          : { type: 'result', id: frame.id, ok: false, code: 'BAD_REQUEST', message: 'bad_frame' },
      );
    }
    const { op } = frame;
    let res: PinResult;
    try {
      if (op.op === 'lock') {
        unlockedGeneration = null;
        res = { ok: true };
      } else if (op.op === 'unlock') {
        res = pins.verify(op.pin);
        if (res.ok) unlockedGeneration = pins.generation;
      } else {
        res = pins.set(op.pin, op.current);
        if (res.ok) unlockedGeneration = pins.generation; // a first PIN, or a change that proved the old one; this connection only
      }
    } catch {
      return out({ type: 'result', id: op.id, ok: false, code: 'INTERNAL', message: 'pin_store_failed' });
    }
    if (!res.ok) return out({ type: 'result', id: op.id, ok: false, code: 'BAD_REQUEST', message: res.reason });
    out({ type: 'result', id: op.id, ok: true, data: { pinSet: pins.isSet(), unlocked: isUnlocked() } });
    pushStatus();
    // The generation moved, so every other connection is locked now; tell them (each computes its own `unlocked`).
    if (op.op === 'set_pin') for (const peer of peers) if (peer !== pushStatus) peer();
  };

  linkReady.then(
    (link) => {
      if (browserGone) return;
      out({ type: 'snapshot', snapshot: link.snapshot });
      pushStatus();
      peers.add(pushStatus); // after the snapshot, so a push never reaches the browser before it
      link.onAny((m) => out(m));
      link.on('close', () => ws.close(1011, 'roastd closed'));
    },
    (err) => {
      out({ type: 'bridge_error', message: describeConnectError(err, socketPath) });
      ws.close(1011, 'roastd unreachable');
    },
  ).catch(() => {});
}
