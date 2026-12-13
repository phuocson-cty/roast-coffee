import type { Result } from '@roast/core';
import type { ServerMessage } from '@roast/protocol/browser';

/** What the browser receives: roastd's pushes plus the bridge's own failure notice and PIN status. */
export type BridgeMessage =
  | ServerMessage
  | { type: 'bridge_error'; message: string }
  | { type: 'bridge_status'; pinSet: boolean; unlocked: boolean };

/** The bridge's own frames (not forwarded to roastd), sent with an id from the same generator as `cmd` frames. */
export type BridgeFrame =
  | { type: 'bridge'; id: string; op: 'unlock'; pin: string }
  | { type: 'bridge'; id: string; op: 'set_pin'; pin: string; current?: string }
  | { type: 'bridge'; id: string; op: 'lock' };

/** The WebSocket address of the page's own server; the operator name rides in the query when there is one. */
export function wsUrl(loc: { protocol: string; host: string }, operator: string | null): string {
  const scheme = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  const query = operator ? `?operator=${encodeURIComponent(operator)}` : '';
  return `${scheme}//${loc.host}/ws${query}`;
}

/** One bridge frame; only the fields its op uses go on the wire. */
export function bridgeFrame(id: string, op: BridgeFrame['op'], args: { pin?: string; current?: string }): BridgeFrame {
  if (op === 'lock') return { type: 'bridge', id, op };
  const pin = args.pin ?? '';
  if (op === 'unlock') return { type: 'bridge', id, op, pin };
  return { type: 'bridge', id, op, pin, ...(args.current === undefined ? {} : { current: args.current }) };
}

const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 10000;

/** Reconnect delay after `attempt` failed tries in a row: 1 s, doubling, at most 10 s. */
export function nextDelay(attempt: number): number {
  return Math.min(BASE_DELAY_MS * 2 ** Math.max(0, attempt), MAX_DELAY_MS);
}

/** roastd ticks every second in every state, so a socket silent this long is dead (a Wi-Fi drop leaves it OPEN for minutes). */
export const STALE_AFTER_MS = 5000;
/** How often the watchdog looks. */
export const WATCHDOG_INTERVAL_MS = 1000;

/** True when no frame has arrived for `limitMs`; `lastFrameAt` and `now` come from the same clock. */
export function isStale(lastFrameAt: number, now: number, limitMs: number): boolean {
  return now - lastFrameAt >= limitMs;
}

/** Commands sent and not yet answered, by id. */
export class PendingResults {
  private readonly waiters = new Map<string, (r: Result<unknown>) => void>();

  add(id: string): Promise<Result<unknown>> {
    return new Promise((resolve) => {
      this.waiters.set(id, resolve);
    });
  }

  settle(id: string, r: Result<unknown>): void {
    const resolve = this.waiters.get(id);
    if (resolve === undefined) return;
    this.waiters.delete(id);
    resolve(r);
  }

  /** The connection is gone: no answer will come for any waiter. */
  failAll(message: string): void {
    const all = [...this.waiters.values()];
    this.waiters.clear();
    for (const resolve of all) resolve({ ok: false, code: 'INTERNAL', message });
  }
}
