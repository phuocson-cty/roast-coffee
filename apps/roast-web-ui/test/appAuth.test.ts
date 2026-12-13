import { describe, expect, test } from 'vitest';
import { appLogin, appLogout, fetchAppStatus, lockStep, recheckDelay, INITIAL_LOCK, type LockState } from '../src/net/appAuth';

interface Call {
  url: string;
  init: RequestInit | undefined;
}

/** A fake fetch answering with one status and body; `calls` records what was asked. */
function fakeFetch(status: number, body: unknown, calls: Call[] = []): typeof fetch {
  return ((url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
  }) as typeof fetch;
}

const failing: typeof fetch = () => Promise.reject(new TypeError('network down'));

describe('fetchAppStatus', () => {
  test('no app PIN: enabled false, locked false', async () => {
    expect(await fetchAppStatus(fakeFetch(200, { enabled: false, locked: false }))).toEqual({ enabled: false, locked: false });
  });

  test('app PIN on and no session: locked', async () => {
    expect(await fetchAppStatus(fakeFetch(200, { enabled: true, locked: true }))).toEqual({ enabled: true, locked: true });
  });

  test('app PIN on and a valid session: enabled but not locked', async () => {
    expect(await fetchAppStatus(fakeFetch(200, { enabled: true, locked: false }))).toEqual({ enabled: true, locked: false });
  });

  test('asks the same-origin status route with the cookie and no cache', async () => {
    const calls: Call[] = [];
    await fetchAppStatus(fakeFetch(200, { enabled: false, locked: false }, calls));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/api/app-status');
    expect(calls[0]!.init?.credentials).toBe('same-origin');
    expect(calls[0]!.init?.cache).toBe('no-store');
  });

  test('a network error gives the open state so a plain HTTP failure never hides the app', async () => {
    expect(await fetchAppStatus(failing)).toEqual({ enabled: false, locked: false });
  });

  test('locked without enabled folds to not locked', async () => {
    expect(await fetchAppStatus(fakeFetch(200, { enabled: false, locked: true }))).toEqual({ enabled: false, locked: false });
  });

  test('the status request carries a timeout signal so a silent server cannot hold the check', async () => {
    const calls: Call[] = [];
    await fetchAppStatus(fakeFetch(200, { enabled: false, locked: false }, calls));
    expect(calls[0]!.init?.signal).toBeInstanceOf(AbortSignal);
  });

  test('an error status or an unreadable body also gives the open state', async () => {
    expect(await fetchAppStatus(fakeFetch(500, { error: 'x' }))).toEqual({ enabled: false, locked: false });
    expect(await fetchAppStatus(fakeFetch(200, 'not json'))).toEqual({ enabled: false, locked: false });
    expect(await fetchAppStatus(fakeFetch(200, { enabled: 'yes' }))).toEqual({ enabled: false, locked: false });
  });
});

describe('appLogin', () => {
  test('200 is ok', async () => {
    expect(await appLogin('1234', fakeFetch(200, { ok: true }))).toEqual({ ok: true });
  });

  test('401 is wrong_pin', async () => {
    expect(await appLogin('1234', fakeFetch(401, { error: 'wrong_pin' }))).toEqual({ ok: false, reason: 'wrong_pin' });
  });

  test('429 keeps locked_out', async () => {
    expect(await appLogin('1234', fakeFetch(429, { error: 'locked_out' }))).toEqual({ ok: false, reason: 'locked_out' });
  });

  test('any other status, or a network error, is failed', async () => {
    for (const status of [400, 403, 413, 415, 500]) {
      expect(await appLogin('1234', fakeFetch(status, { error: 'x' })), String(status)).toEqual({ ok: false, reason: 'failed' });
    }
    expect(await appLogin('1234', failing)).toEqual({ ok: false, reason: 'failed' });
  });

  test('the PIN goes in a JSON body only, never in the URL', async () => {
    const calls: Call[] = [];
    await appLogin('s3cret pin', fakeFetch(200, { ok: true }, calls));
    const call = calls[0]!;
    expect(call.url).toBe('/api/app-login');
    expect(call.url).not.toContain('s3cret');
    expect(call.init?.method).toBe('POST');
    expect(call.init?.credentials).toBe('same-origin');
    expect(new Headers(call.init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(call.init?.body))).toEqual({ pin: 's3cret pin' });
  });
});

describe('appLogout', () => {
  test('posts to the logout route with the cookie and resolves', async () => {
    const calls: Call[] = [];
    await appLogout(fakeFetch(200, { ok: true }, calls));
    expect(calls[0]!.url).toBe('/api/app-logout');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(calls[0]!.init?.credentials).toBe('same-origin');
  });

  test('a network error does not throw', async () => {
    await expect(appLogout(failing)).resolves.toBeUndefined();
  });
});

describe('lockStep', () => {
  const step = (s: LockState, e: Parameters<typeof lockStep>[1]): LockState => lockStep(s, e);

  test('starts by checking', () => {
    expect(INITIAL_LOCK).toEqual({ step: 'checking', enabled: false, reason: null });
  });

  test('checking then a locked status shows the lock', () => {
    expect(step(INITIAL_LOCK, { type: 'status', enabled: true, locked: true })).toEqual({ step: 'locked', enabled: true, reason: null });
  });

  test('checking then an open status opens, remembering whether the PIN is on', () => {
    expect(step(INITIAL_LOCK, { type: 'status', enabled: false, locked: false })).toEqual({ step: 'open', enabled: false, reason: null });
    expect(step(INITIAL_LOCK, { type: 'status', enabled: true, locked: false })).toEqual({ step: 'open', enabled: true, reason: null });
  });

  test('a status that arrives outside checking changes nothing', () => {
    const open: LockState = { step: 'open', enabled: true, reason: null };
    expect(step(open, { type: 'status', enabled: true, locked: true })).toBe(open);
  });

  test('locked, submit, ok opens', () => {
    const locked: LockState = { step: 'locked', enabled: true, reason: null };
    const submitting = step(locked, { type: 'submit' });
    expect(submitting).toEqual({ step: 'submitting', enabled: true, reason: null });
    expect(step(submitting, { type: 'result', result: { ok: true } })).toEqual({ step: 'open', enabled: true, reason: null });
  });

  test('a wrong PIN returns to locked with the reason, and the next submit clears it', () => {
    const submitting: LockState = { step: 'submitting', enabled: true, reason: null };
    const wrong = step(submitting, { type: 'result', result: { ok: false, reason: 'wrong_pin' } });
    expect(wrong).toEqual({ step: 'locked', enabled: true, reason: 'wrong_pin' });
    expect(step(wrong, { type: 'submit' }).reason).toBeNull();
    expect(step(submitting, { type: 'result', result: { ok: false, reason: 'locked_out' } }).reason).toBe('locked_out');
    expect(step(submitting, { type: 'result', result: { ok: false, reason: 'failed' } }).reason).toBe('failed');
  });

  test('submit is ignored unless locked, and a result unless submitting', () => {
    const open: LockState = { step: 'open', enabled: true, reason: null };
    expect(step(open, { type: 'submit' })).toBe(open);
    expect(step(INITIAL_LOCK, { type: 'submit' })).toBe(INITIAL_LOCK);
    expect(step(open, { type: 'result', result: { ok: false, reason: 'wrong_pin' } })).toBe(open);
  });

  test('a refused socket while open goes to rechecking, which keeps what the last status said', () => {
    const open: LockState = { step: 'open', enabled: true, reason: null };
    expect(step(open, { type: 'refused' })).toEqual({ step: 'rechecking', enabled: true, reason: null });
  });

  test('rechecking then an open status opens again', () => {
    const re: LockState = { step: 'rechecking', enabled: true, reason: null };
    expect(step(re, { type: 'status', enabled: true, locked: false })).toEqual({ step: 'open', enabled: true, reason: null });
    expect(step(re, { type: 'status', enabled: false, locked: false })).toEqual({ step: 'open', enabled: false, reason: null });
  });

  test('rechecking then a locked status shows the lock', () => {
    const re: LockState = { step: 'rechecking', enabled: true, reason: null };
    expect(step(re, { type: 'status', enabled: true, locked: true })).toEqual({ step: 'locked', enabled: true, reason: null });
  });

  test('a refusal while already rechecking changes nothing', () => {
    const re: LockState = { step: 'rechecking', enabled: true, reason: null };
    expect(step(re, { type: 'refused' })).toBe(re);
  });

  test('submit, result and sign-out do not apply while rechecking', () => {
    const re: LockState = { step: 'rechecking', enabled: true, reason: null };
    expect(step(re, { type: 'submit' })).toBe(re);
    expect(step(re, { type: 'result', result: { ok: true } })).toBe(re);
    expect(step(re, { type: 'signedOut' })).toBe(re);
  });

  test('a refusal while locked or submitting changes nothing', () => {
    const locked: LockState = { step: 'locked', enabled: true, reason: null };
    expect(step(locked, { type: 'refused' })).toBe(locked);
  });

  test('signing out returns to locked when the app PIN is on', () => {
    const open: LockState = { step: 'open', enabled: true, reason: null };
    expect(step(open, { type: 'signedOut' })).toEqual({ step: 'locked', enabled: true, reason: null });
    const noPin: LockState = { step: 'open', enabled: false, reason: null };
    expect(step(noPin, { type: 'signedOut' })).toBe(noPin);
  });
});

describe('recheckDelay', () => {
  test('the first re-check is at once, then it backs off like the reconnect (1 s, doubling, at most 10 s)', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(recheckDelay)).toEqual([0, 1000, 2000, 4000, 8000, 10000, 10000]);
  });
});
