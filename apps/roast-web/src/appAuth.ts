import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'roast_session';
const SESSION_MS = 12 * 3_600_000;
const SESSION_SECONDS = SESSION_MS / 1000;
const DEFAULT_MAX_SESSIONS = 64;
const MAX_WRONG = 5;
const LOCKOUT_MS = 30_000;
/** A real Cookie header is a few hundred bytes; anything longer is not parsed (no work for an attacker to cause). */
const MAX_COOKIE_HEADER = 4096;
const SESSION_ID = /^[0-9a-f]{64}$/;
const COOKIE_ATTRS = 'Path=/; HttpOnly; SameSite=Strict'; // not Secure: the Pi serves plain HTTP

export type AppLogin = { ok: true; setCookie: string } | { ok: false; reason: 'wrong_pin' | 'locked_out'; retryAfterSec?: number };

export interface AppAuth {
  /** False when no app PIN is configured: nothing is guarded. */
  enabled: boolean;
  /** True when the Cookie header holds a live session id, or when the guard is off. */
  isAuthed(cookieHeader: string | undefined): boolean;
  login(pin: string): AppLogin;
  /** Ends the session named by the cookie (if any) and returns the Set-Cookie that clears it. */
  logout(cookieHeader: string | undefined): string;
}

/** Every `roast_session` value in a Cookie header, in order. Malformed pairs are skipped; nothing here can backtrack. */
function sessionIds(header: string | undefined): string[] {
  if (header === undefined || header.length === 0 || header.length > MAX_COOKIE_HEADER) return [];
  const ids: string[] = [];
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    if (pair.slice(0, eq).trim() !== COOKIE_NAME) continue;
    const value = pair.slice(eq + 1).trim();
    if (SESSION_ID.test(value)) ids.push(value);
  }
  return ids;
}

const sha256 = (s: string): Buffer => createHash('sha256').update(s, 'utf8').digest();

/**
 * The optional whole-app PIN (`ROAST_WEB_PIN`): a login that hands out an in-memory session cookie.
 * Separate from the Settings/e-mail `PinStore`. The PIN itself is kept only as a hash and compared in constant time;
 * sessions are random ids that last 12 h and are capped (the oldest goes first); five wrong PINs in a row lock the
 * login for 30 s, for everyone, not per client.
 */
export function createAppAuth(pin: string | undefined, opts: { now?: () => number; maxSessions?: number } = {}): AppAuth {
  const now = opts.now ?? Date.now;
  const maxSessions = opts.maxSessions ?? DEFAULT_MAX_SESSIONS;
  const enabled = pin !== undefined && pin !== '';
  const pinHash = enabled ? sha256(pin) : null;
  const sessions = new Map<string, number>(); // id -> expiry; insertion order is age order
  let wrong = 0;
  let lockedUntil = 0;

  const isAuthed = (header: string | undefined): boolean => {
    if (!enabled) return true;
    for (const id of sessionIds(header)) {
      const expires = sessions.get(id);
      if (expires === undefined) continue;
      if (expires > now()) return true;
      sessions.delete(id);
    }
    return false;
  };

  const login = (given: string): AppLogin => {
    if (!enabled || pinHash === null) return { ok: false, reason: 'wrong_pin' };
    const t = now();
    if (t < lockedUntil) return { ok: false, reason: 'locked_out', retryAfterSec: Math.max(1, Math.ceil((lockedUntil - t) / 1000)) };
    if (!timingSafeEqual(sha256(typeof given === 'string' ? given : ''), pinHash)) {
      wrong++;
      if (wrong >= MAX_WRONG) {
        wrong = 0;
        lockedUntil = t + LOCKOUT_MS;
      }
      return { ok: false, reason: 'wrong_pin' };
    }
    wrong = 0;
    for (const [id, expires] of sessions) if (expires <= t) sessions.delete(id);
    while (sessions.size >= maxSessions) sessions.delete(sessions.keys().next().value as string);
    const id = randomBytes(32).toString('hex');
    sessions.set(id, t + SESSION_MS);
    return { ok: true, setCookie: `${COOKIE_NAME}=${id}; ${COOKIE_ATTRS}; Max-Age=${SESSION_SECONDS}` };
  };

  const logout = (header: string | undefined): string => {
    for (const id of sessionIds(header)) sessions.delete(id);
    return `${COOKIE_NAME}=; ${COOKIE_ATTRS}; Max-Age=0`;
  };

  return { enabled, isAuthed, login, logout };
}
