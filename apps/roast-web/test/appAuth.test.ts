import { expect, test } from 'vitest';
import { createAppAuth } from '../src/appAuth.js';

const PIN = 'correct-horse-9';
const HOUR = 3_600_000;

function make(opts: { maxSessions?: number } = {}) {
  let t = 1_000_000;
  const auth = createAppAuth(PIN, { now: () => t, ...opts });
  return { auth, advance: (ms: number) => (t += ms) };
}

/** `roast_session=<id>` from a Set-Cookie value, as a browser would send it back. */
function cookieOf(setCookie: string): string {
  return setCookie.split(';')[0]!;
}

function loginOk(auth: ReturnType<typeof createAppAuth>, pin = PIN): string {
  const r = auth.login(pin);
  if (!r.ok) throw new Error(`login failed: ${r.reason}`);
  return r.setCookie;
}

test('a correct PIN gives a session cookie that isAuthed accepts', () => {
  const { auth } = make();
  expect(auth.enabled).toBe(true);
  const setCookie = loginOk(auth);
  expect(setCookie).toMatch(/^roast_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200$/);
  expect(setCookie).not.toContain('Secure');
  expect(auth.isAuthed(cookieOf(setCookie))).toBe(true);
  expect(auth.isAuthed(`theme=dark; ${cookieOf(setCookie)}; other=1`)).toBe(true);
});

test('a wrong PIN is wrong_pin and sets no cookie', () => {
  const { auth } = make();
  const r = auth.login('not-the-pin');
  expect(r).toEqual({ ok: false, reason: 'wrong_pin' });
});

test('five wrong PINs lock logins for 30 s, then the correct PIN works again', () => {
  const { auth, advance } = make();
  for (let i = 0; i < 5; i++) expect(auth.login(`wrong-${i}`)).toMatchObject({ ok: false, reason: 'wrong_pin' });
  advance(10_000);
  expect(auth.login(PIN)).toMatchObject({ ok: false, reason: 'locked_out' }); // even the right PIN, while locked
  advance(21_000); // 31 s after the fifth failure
  expect(auth.login(PIN).ok).toBe(true);
});

test('a correct PIN resets the count of wrong ones', () => {
  const { auth } = make();
  for (let i = 0; i < 4; i++) auth.login('wrong');
  expect(auth.login(PIN).ok).toBe(true);
  for (let i = 0; i < 4; i++) expect(auth.login('wrong')).toMatchObject({ reason: 'wrong_pin' });
  expect(auth.login(PIN).ok).toBe(true);
});

test('a session expires 12 h after login', () => {
  const { auth, advance } = make();
  const cookie = cookieOf(loginOk(auth));
  advance(12 * HOUR - 1000);
  expect(auth.isAuthed(cookie)).toBe(true);
  advance(2000); // 12 h + 1 s
  expect(auth.isAuthed(cookie)).toBe(false);
});

test('the 65th session evicts the oldest', () => {
  const { auth } = make();
  const cookies: string[] = [];
  for (let i = 0; i < 65; i++) cookies.push(cookieOf(loginOk(auth)));
  expect(auth.isAuthed(cookies[0])).toBe(false);
  expect(auth.isAuthed(cookies[1])).toBe(true);
  expect(auth.isAuthed(cookies[64])).toBe(true);
});

test('the session cap is configurable', () => {
  const { auth } = make({ maxSessions: 2 });
  const a = cookieOf(loginOk(auth));
  const b = cookieOf(loginOk(auth));
  const c = cookieOf(loginOk(auth));
  expect([auth.isAuthed(a), auth.isAuthed(b), auth.isAuthed(c)]).toEqual([false, true, true]);
});

test('forged, malformed and missing cookies are not authed', () => {
  const { auth } = make();
  loginOk(auth);
  const forged = `roast_session=${'a'.repeat(64)}`;
  for (const header of [
    undefined,
    '',
    forged,
    'roast_session=',
    'roast_session',
    '=roast_session',
    ';;;',
    'roast_session=short',
    `roast_session=${'g'.repeat(64)}`,
    `roast_session=${'a'.repeat(100_000)}`,
    `${'x'.repeat(100_000)}`,
  ]) {
    expect(auth.isAuthed(header)).toBe(false);
  }
});

test('a cookie of the same name among malformed pairs still works', () => {
  const { auth } = make();
  const cookie = cookieOf(loginOk(auth));
  expect(auth.isAuthed(`;=;a;;b==c; ${cookie}; ;`)).toBe(true);
});

test('logout ends the session and returns a clearing cookie', () => {
  const { auth } = make();
  const cookie = cookieOf(loginOk(auth));
  const cleared = auth.logout(cookie);
  expect(cleared).toBe('roast_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
  expect(auth.isAuthed(cookie)).toBe(false);
  expect(auth.logout(undefined)).toBe(cleared); // no cookie: still clears
});

test('without a PIN the guard is off and everything passes', () => {
  for (const pin of [undefined, '']) {
    const auth = createAppAuth(pin);
    expect(auth.enabled).toBe(false);
    expect(auth.isAuthed(undefined)).toBe(true);
    expect(auth.login('anything')).toMatchObject({ ok: false });
  }
});

test('nothing the guard hands out contains the PIN', () => {
  const { auth } = make();
  const out = [loginOk(auth), JSON.stringify(auth.login('wrong')), auth.logout(undefined), JSON.stringify(auth)];
  for (let i = 0; i < 5; i++) out.push(JSON.stringify(auth.login('wrong')));
  out.push(JSON.stringify(auth.login(PIN)));
  for (const s of out) expect(s).not.toContain(PIN);
});
