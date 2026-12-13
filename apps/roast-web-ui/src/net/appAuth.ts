import { nextDelay } from './socket';

/** What `/api/app-status` says: whether the whole-app PIN is on, and whether this browser has no valid session. */
export interface AppStatus {
  enabled: boolean;
  locked: boolean;
}

export type LoginFailure = 'wrong_pin' | 'locked_out' | 'failed';
export type LoginResult = { ok: true } | { ok: false; reason: LoginFailure };

/** A status check that has not answered by then counts as a failure (the open state). */
const STATUS_TIMEOUT_MS = 5000;

/** The state a browser that cannot be told anything is in: the app is shown (a failed fetch must never hide it). */
const OPEN: AppStatus = { enabled: false, locked: false };

/**
 * Asks the page's own server whether the app is locked. The cookie is HttpOnly: the page never reads it, it only rides along.
 * A network error, an error status or an unreadable body all give the open state; a socket the server then refuses
 * comes back through `lockStep`'s `refused` event and asks again.
 */
export async function fetchAppStatus(fetchFn: typeof fetch = fetch): Promise<AppStatus> {
  try {
    const res = await fetchFn('/api/app-status', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
    if (!res.ok) return OPEN;
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) return OPEN;
    const { enabled, locked } = body as { enabled?: unknown; locked?: unknown };
    if (typeof enabled !== 'boolean' || typeof locked !== 'boolean') return OPEN;
    return { enabled, locked: enabled && locked };
  } catch {
    return OPEN;
  }
}

/**
 * Sends the PIN to the login route: a JSON body, never a URL, and nothing here keeps it. 200 is ok, 401 a wrong PIN, 429 a
 * lock-out, anything else (or no answer) `failed`.
 */
export async function appLogin(pin: string, fetchFn: typeof fetch = fetch): Promise<LoginResult> {
  try {
    const res = await fetchFn('/api/app-login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    if (res.status === 200) return { ok: true };
    if (res.status === 401) return { ok: false, reason: 'wrong_pin' };
    if (res.status === 429) return { ok: false, reason: 'locked_out' };
    return { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** Ends the session (the server clears the cookie). A failure is ignored: the next status check tells the truth. */
export async function appLogout(fetchFn: typeof fetch = fetch): Promise<void> {
  try {
    await fetchFn('/api/app-logout', { method: 'POST', credentials: 'same-origin' });
  } catch {
    // no answer: nothing to undo here
  }
}

/** How long to wait before re-asking after `refusals` sockets in a row closed before they opened: at once, then 1 s, doubling, at most 10 s. */
export function recheckDelay(refusals: number): number {
  return refusals <= 0 ? 0 : nextDelay(refusals - 1);
}

export interface LockState {
  /** `checking` is the first status check (a blank page); `rechecking` is a later one after a refused socket (the app stays on screen, no socket). */
  step: 'checking' | 'rechecking' | 'open' | 'locked' | 'submitting';
  /** Whether the server has an app PIN at all (last answer of the status check). */
  enabled: boolean;
  /** Why the last sign-in did not open the app; null before the first try and while one is under way. */
  reason: LoginFailure | null;
}

export type LockEvent =
  | { type: 'status'; enabled: boolean; locked: boolean }
  | { type: 'submit' }
  | { type: 'result'; result: LoginResult }
  | { type: 'refused' }
  | { type: 'signedOut' };

export const INITIAL_LOCK: LockState = { step: 'checking', enabled: false, reason: null };

/**
 * The lock screen's life: checking the status, then locked (the PIN screen) or open (the app, whose socket may connect).
 * An event that does not apply to the current step returns the same state object.
 */
export function lockStep(state: LockState, event: LockEvent): LockState {
  switch (event.type) {
    case 'status':
      if (state.step !== 'checking' && state.step !== 'rechecking') return state;
      return { step: event.locked ? 'locked' : 'open', enabled: event.enabled, reason: null };
    case 'submit':
      return state.step === 'locked' ? { ...state, step: 'submitting', reason: null } : state;
    case 'result':
      if (state.step !== 'submitting') return state;
      return event.result.ok ? { ...state, step: 'open', reason: null } : { ...state, step: 'locked', reason: event.result.reason };
    case 'refused':
      return state.step === 'open' ? { ...state, step: 'rechecking', reason: null } : state;
    case 'signedOut':
      return state.step === 'open' && state.enabled ? { ...state, step: 'locked', reason: null } : state;
  }
}
