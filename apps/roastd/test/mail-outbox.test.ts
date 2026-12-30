import { mkdtempSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { BatchMeta } from '@roast/core';
import type { EmailStatus } from '@roast/protocol';
import { Store } from '../src/store.js';
import type { OutboxRow } from '../src/store.js';
import type { MailMessage } from '../src/mail/compose.js';
import {
  GIVE_UP_AFTER_MS, MAX_EMAILS_PER_HOUR, Outbox, RETRY_DELAYS_MS, RateLimitError, isPermanent,
} from '../src/mail/outbox.js';
import { smtpTransport, transportOptions } from '../src/mail/transport.js';

const SECRET = 'hunter2-p@ss';
const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

const opened: Store[] = [];
const dbFile = () => join(mkdtempSync(join(tmpdir(), 'roastd-outbox-')), 'roast.db');
const open = (file = dbFile()) => {
  const s = Store.open(file);
  opened.push(s);
  return s;
};
afterEach(() => {
  while (opened.length) opened.pop()!.close();
});

const meta = (id: string): BatchMeta => ({
  id, lot: 'Cau Dat', weightKg: 15, roastedKg: null, operator: 'Lan', profileId: 'simulator',
  chargeAt: 1000, endedAt: null, status: 'roasting',
});

const message = (row: OutboxRow): MailMessage => ({
  from: 'roastery@example.com', to: row.to, subject: `Report ${row.batchId}`, text: 'text', html: '<p>html</p>', attachments: [],
});

/** An outbox over a fresh store with an injected clock, a scripted `send` and recorded pushes and logs. */
function setup(opts: { store?: Store; send?: (m: MailMessage) => Promise<void>; secret?: string | undefined } = {}) {
  const store = opts.store ?? open();
  if (!store.getBatch('A')) store.createBatch(meta('A'));
  const clock = { now: T0 };
  const sent: MailMessage[] = [];
  const pushes: EmailStatus[] = [];
  const logs: string[] = [];
  const send = opts.send ?? (async (m: MailMessage) => void sent.push(m));
  const secret = 'secret' in opts ? opts.secret : SECRET;
  const outbox = new Outbox({
    store,
    send,
    build: async (row) => message(row),
    now: () => clock.now,
    secret: () => secret,
    onStatus: (s) => pushes.push(s),
    log: (m) => logs.push(m),
  });
  return { store, outbox, clock, sent, pushes, logs };
}

const errorWith = (props: Record<string, unknown>, text = 'boom') => Object.assign(new Error(text), props);
const rowOf = (store: Store, id: number) => (store as unknown as {
  db: { prepare(s: string): { get(id: number): Record<string, unknown> } };
}).db.prepare('SELECT * FROM outbox WHERE id = ?').get(id);

test('a sent mail is marked sent', async () => {
  const { store, outbox, clock, sent, pushes } = setup();
  const id = outbox.enqueue('A', 'a@b.co');
  store.updateEmail(id, { lastError: 'an older failure' });
  await outbox.tick();
  expect(sent.map((m) => [m.to, m.subject])).toEqual([['a@b.co', 'Report A']]);
  expect(rowOf(store, id)).toMatchObject({ status: 'sent', attempts: 1, sent_at: clock.now, last_error: null });
  expect(pushes).toEqual([
    { outboxId: id, batchId: 'A', to: 'a@b.co', status: 'sending' },
    { outboxId: id, batchId: 'A', to: 'a@b.co', status: 'sent' },
  ]);
  await outbox.tick();
  expect(sent).toHaveLength(1);
});

test('a network error retries with backoff', async () => {
  const { store, outbox, clock, pushes } = setup({
    send: async () => {
      throw errorWith({ code: 'ETIMEDOUT' }, 'Connection timeout');
    },
  });
  const id = outbox.enqueue('A', 'a@b.co');
  expect(RETRY_DELAYS_MS).toEqual([30_000, 120_000, 600_000, 1_800_000, 3_600_000]);
  const expected = [30_000, 120_000, 600_000, 1_800_000, 3_600_000, 3_600_000, 3_600_000];
  for (const [i, delay] of expected.entries()) {
    await outbox.tick();
    expect(rowOf(store, id)).toMatchObject({ status: 'queued', attempts: i + 1, next_at: clock.now + delay, last_error: 'Connection timeout' });
    expect(pushes.at(-1)).toEqual({
      outboxId: id, batchId: 'A', to: 'a@b.co', status: 'retrying', error: 'Connection timeout', nextAt: clock.now + delay,
    });
    clock.now += delay - 1; // not due yet: nothing is tried
    const before = pushes.length;
    await outbox.tick();
    expect(pushes).toHaveLength(before);
    clock.now += 1;
  }
});

test('an auth error fails at once', async () => {
  const { store, outbox, pushes, clock } = setup({
    send: async () => {
      throw errorWith({ code: 'EAUTH', responseCode: 535 }, 'Invalid login: 535 Username and Password not accepted');
    },
  });
  const id = outbox.enqueue('A', 'a@b.co');
  await outbox.tick();
  expect(rowOf(store, id)).toMatchObject({ status: 'failed', attempts: 1, last_error: 'Invalid login: 535 Username and Password not accepted' });
  expect(pushes.map((p) => p.status)).toEqual(['sending', 'failed']);
  expect(pushes.at(-1)).toMatchObject({ status: 'failed', error: 'Invalid login: 535 Username and Password not accepted' });
  expect(pushes.at(-1)).not.toHaveProperty('nextAt');
  clock.now += 10 * HOUR;
  await outbox.tick(); // never retried
  expect(pushes).toHaveLength(2);
});

test('isPermanent is true only for auth, envelope and 5xx replies', () => {
  expect(isPermanent({ code: 'EAUTH' })).toBe(true);
  expect(isPermanent({ code: 'EENVELOPE' })).toBe(true);
  expect(isPermanent({ code: 'EAUTH', responseCode: 535 })).toBe(true);
  expect(isPermanent({ code: 'EMESSAGE', responseCode: 550 })).toBe(true);
  expect(isPermanent({ responseCode: 500 })).toBe(true);
  expect(isPermanent({ responseCode: 599 })).toBe(true);
  for (const code of ['ECONNECTION', 'ETIMEDOUT', 'EDNS', 'ESOCKET']) expect(isPermanent({ code })).toBe(false);
  expect(isPermanent({ code: 'ECONNECTION', responseCode: 421 })).toBe(false);
  expect(isPermanent({ responseCode: 451 })).toBe(false);
  expect(isPermanent({ code: 'EAUTH', responseCode: 454 })).toBe(false); // Gmail: too many login attempts
  expect(isPermanent({ code: 'EENVELOPE', responseCode: 451 })).toBe(false);
  expect(isPermanent({ responseCode: 600 })).toBe(false);
  expect(isPermanent(new Error('plain'))).toBe(false);
  expect(isPermanent('EAUTH')).toBe(false);
  expect(isPermanent(null)).toBe(false);
  expect(isPermanent(undefined)).toBe(false);
});

test('gives up after 24 hours', async () => {
  const { store, outbox, clock, pushes } = setup({
    send: async () => {
      throw errorWith({ code: 'ECONNECTION' }, 'getaddrinfo failed');
    },
  });
  const id = outbox.enqueue('A', 'a@b.co');
  expect(GIVE_UP_AFTER_MS).toBe(86_400_000);
  clock.now = T0 + GIVE_UP_AFTER_MS - 1;
  await outbox.tick();
  expect(rowOf(store, id)).toMatchObject({ status: 'queued', attempts: 1 });
  expect(pushes.at(-1)?.status).toBe('retrying');
  clock.now = T0 + GIVE_UP_AFTER_MS;
  await outbox.tick(); // not due yet: the last failure queued it 30 s ahead
  expect(rowOf(store, id)).toMatchObject({ status: 'queued', attempts: 1 });
  clock.now = T0 + GIVE_UP_AFTER_MS + 30_000;
  await outbox.tick();
  expect(rowOf(store, id)).toMatchObject({ status: 'failed', attempts: 2, last_error: 'getaddrinfo failed' });
  expect(pushes.at(-1)).toMatchObject({ outboxId: id, status: 'failed', error: 'getaddrinfo failed' });
  expect(pushes.at(-1)).not.toHaveProperty('nextAt');
});

test('errors are redacted', async () => {
  const text = `535 Invalid login for user with password ${SECRET} (${SECRET})`;
  const { store, outbox, pushes, logs } = setup({
    send: async (m) => {
      throw m.to === 'a@b.co' ? errorWith({ code: 'EAUTH', responseCode: 535 }, text) : errorWith({ code: 'ETIMEDOUT' }, text);
    },
  });
  const failed = outbox.enqueue('A', 'a@b.co');
  const retrying = outbox.enqueue('A', 'c@d.co');
  await outbox.tick();
  for (const id of [failed, retrying]) {
    const last = String(rowOf(store, id).last_error);
    expect(last).toContain('***');
    expect(last).toContain('Invalid login'); // the readable part stays
    expect(last).not.toContain(SECRET);
  }
  expect(pushes.filter((p) => p.error).map((p) => p.error)).toHaveLength(2);
  for (const p of pushes) expect(JSON.stringify(p)).not.toContain(SECRET);
  expect(logs.length).toBeGreaterThan(0);
  for (const l of logs) expect(l).not.toContain(SECRET);
});

test('a build failure fails the mail with a redacted message', async () => {
  const store = open();
  store.createBatch(meta('A'));
  const clock = { now: T0 };
  const pushes: EmailStatus[] = [];
  const outbox = new Outbox({
    store,
    send: async () => {
      throw new Error('send must not be called');
    },
    build: async () => {
      throw new Error(`batch A not found ${SECRET}`);
    },
    now: () => clock.now,
    secret: () => SECRET,
    onStatus: (s) => pushes.push(s),
    log: () => undefined,
  });
  const id = outbox.enqueue('A', 'a@b.co');
  await outbox.tick();
  expect(rowOf(store, id)).toMatchObject({ status: 'failed', attempts: 1, last_error: 'batch A not found ***' });
  expect(pushes.map((p) => p.status)).toEqual(['sending', 'failed']);
});

test('a queued mail survives a restart', async () => {
  const file = dbFile();
  const first = setup({ store: open(file) });
  const id = first.outbox.enqueue('A', 'a@b.co');
  first.store.updateEmail(id, { status: 'sending' }); // the daemon died in the middle of a send
  first.store.close();
  opened.splice(opened.indexOf(first.store), 1);

  const second = setup({ store: open(file) });
  await second.outbox.tick();
  expect(second.sent).toHaveLength(0); // still marked sending until recover()
  second.outbox.recover();
  await second.outbox.tick();
  expect(second.sent.map((m) => m.to)).toEqual(['a@b.co']);
  expect(rowOf(second.store, id)).toMatchObject({ status: 'sent', attempts: 1 });
});

test('a retry waiting for its time survives a restart', async () => {
  const file = dbFile();
  const failing = async () => {
    throw errorWith({ code: 'ETIMEDOUT' }, 'Connection timeout');
  };
  const first = setup({ store: open(file), send: failing });
  const id = first.outbox.enqueue('A', 'a@b.co');
  await first.outbox.tick();
  first.store.close();
  opened.splice(opened.indexOf(first.store), 1);

  const second = setup({ store: open(file) });
  second.outbox.recover();
  await second.outbox.tick();
  expect(second.sent).toHaveLength(0); // its 30 s have not passed
  second.clock.now = T0 + 30_000;
  await second.outbox.tick();
  expect(second.sent).toHaveLength(1);
  expect(rowOf(second.store, id)).toMatchObject({ status: 'sent', attempts: 2 });
});

test('rate limit', () => {
  const { outbox, clock } = setup();
  expect(MAX_EMAILS_PER_HOUR).toBe(30);
  for (let i = 0; i < 30; i++) outbox.enqueue('A', `u${i}@b.co`);
  expect(() => outbox.enqueue('A', 'late@b.co')).toThrow(RateLimitError);
  clock.now = T0 + HOUR; // the first mails are exactly one hour old: they still count
  expect(() => outbox.enqueue('A', 'late@b.co')).toThrow(RateLimitError);
  clock.now = T0 + HOUR + 1;
  expect(() => outbox.enqueue('A', 'late@b.co')).not.toThrow();
});

test('ticks do not overlap', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let calls = 0;
  const { outbox, store } = setup({
    send: async () => {
      calls++;
      await gate;
    },
  });
  const id = outbox.enqueue('A', 'a@b.co');
  outbox.enqueue('A', 'c@d.co');
  const running = outbox.tick();
  await new Promise((r) => setImmediate(r));
  expect(calls).toBe(1);
  expect(rowOf(store, id).status).toBe('sending');
  await outbox.tick(); // returns at once, sends nothing
  expect(calls).toBe(1);
  release();
  await running;
  expect(calls).toBe(2); // one at a time, the second after the first
  await outbox.tick();
  expect(calls).toBe(2);
});

test('a tick during a running tick makes the running one look again', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const to: string[] = [];
  const { outbox } = setup({
    send: async (m) => {
      to.push(m.to);
      if (to.length === 1) await gate;
    },
  });
  outbox.enqueue('A', 'first@b.co');
  const running = outbox.tick();
  await new Promise((r) => setImmediate(r));
  expect(to).toEqual(['first@b.co']);
  outbox.enqueue('A', 'second@b.co');
  await outbox.tick(); // returns at once; the running loop picks the new mail up
  expect(to).toEqual(['first@b.co']);
  release();
  await running;
  expect(to).toEqual(['first@b.co', 'second@b.co']);
});

test('a throwing status listener does not stall the queue', async () => {
  const store = open();
  store.createBatch(meta('A'));
  const sent: string[] = [];
  const logs: string[] = [];
  const outbox = new Outbox({
    store,
    send: async (m) => void sent.push(m.to),
    build: async (row) => message(row),
    now: () => T0,
    secret: () => SECRET,
    onStatus: () => {
      throw new Error('listener broke');
    },
    log: (m) => logs.push(m),
  });
  const id = outbox.enqueue('A', 'a@b.co');
  await outbox.tick();
  expect(sent).toEqual(['a@b.co']);
  expect(rowOf(store, id).status).toBe('sent');
  expect(logs.some((l) => l.includes('listener broke'))).toBe(true);
});

test('smtpTransport rejects with a retryable error when nothing listens', async () => {
  const send = smtpTransport({ host: '127.0.0.1', port: 1, secure: false, user: 'u@example.com', from: 'u@example.com', password: SECRET });
  const m = message({ id: 1, batchId: 'A', to: 'a@b.co', status: 'queued', attempts: 0, nextAt: 0, lastError: null, createdAt: 0, sentAt: null, locale: null, dayBatches: null });
  const err = await send(m).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(Error);
  expect(['ECONNECTION', 'ESOCKET', 'ETIMEDOUT']).toContain((err as { code?: string }).code);
  expect(isPermanent(err)).toBe(false);
  expect((err as Error).message).not.toContain(SECRET);
}, 8000);

test('the sent update clears an earlier error', async () => {
  const { store, outbox, clock } = setup({
    send: (() => {
      let n = 0;
      return async () => {
        if (n++ === 0) throw errorWith({ code: 'ETIMEDOUT' }, 'Connection timeout');
      };
    })(),
  });
  const id = outbox.enqueue('A', 'a@b.co');
  await outbox.tick();
  expect(rowOf(store, id).last_error).toBe('Connection timeout');
  clock.now += 30_000;
  await outbox.tick();
  expect(rowOf(store, id)).toMatchObject({ status: 'sent', last_error: null });
});

test('tick never rejects, even when the database does', async () => {
  const { store, outbox, logs, sent } = setup();
  store.dueEmails = () => {
    throw new Error(`disk I/O error ${SECRET}`);
  };
  await expect(outbox.tick()).resolves.toBeUndefined();
  expect(logs).toHaveLength(1);
  expect(logs[0]).toContain('disk I/O error ***');
  expect(logs[0]).not.toContain(SECRET);
  store.dueEmails = Store.prototype.dueEmails; // the guard was released: a mail queued now is sent
  outbox.enqueue('A', 'a@b.co');
  await outbox.tick();
  expect(sent.map((m) => m.to)).toEqual(['a@b.co']);
});

test('a failed database write puts a sending row back in the queue', async () => {
  const { store, outbox, sent, logs } = setup();
  const id = outbox.enqueue('A', 'a@b.co');
  const real = store.updateEmail.bind(store);
  let failures = 1;
  store.updateEmail = (rowId, patch) => {
    if (patch.status === 'sent' && failures-- > 0) throw new Error('database is locked');
    real(rowId, patch);
  };
  await outbox.tick();
  expect(rowOf(store, id).status).toBe('queued');
  expect(logs.some((l) => l.includes('database is locked'))).toBe(true);
  await outbox.tick(); // at least once: the mail was sent before the write failed, and goes again
  expect(sent).toHaveLength(2);
  expect(rowOf(store, id).status).toBe('sent');
});

test('transport options require STARTTLS whenever a password would be sent over a plain connection', () => {
  const base = { host: 'smtp.example.com', from: 'a@example.com' };
  const plain587 = transportOptions({ ...base, port: 587, secure: false, user: 'u', password: SECRET });
  expect(plain587).toMatchObject({
    host: 'smtp.example.com', port: 587, secure: false, requireTLS: true, auth: { user: 'u', pass: SECRET },
    connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 30_000,
  });
  const tls465 = transportOptions({ ...base, port: 465, secure: true, user: 'u', password: SECRET });
  expect(tls465).toMatchObject({ port: 465, secure: true, requireTLS: false, auth: { user: 'u', pass: SECRET } });
  expect(transportOptions({ ...base, port: 25, secure: false, user: 'u', password: SECRET })).toMatchObject({
    port: 25, secure: false, requireTLS: true, auth: { user: 'u', pass: SECRET },
  });
  const open25 = transportOptions({ ...base, port: 25, secure: false, user: '' });
  expect(open25.requireTLS).toBe(false);
  expect(open25.auth).toBeUndefined();
});

test('smtpTransport gives up on a server that accepts but never answers', async () => {
  const sockets: Socket[] = [];
  const closed: Promise<void>[] = [];
  const server = createServer((s) => {
    sockets.push(s);
    closed.push(new Promise((r) => s.once('close', () => r())));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  try {
    const send = smtpTransport({ host: '127.0.0.1', port, secure: false, user: '', from: 'u@example.com' }, 100);
    const m = message({ id: 1, batchId: 'A', to: 'a@b.co', status: 'queued', attempts: 0, nextAt: 0, lastError: null, createdAt: 0, sentAt: null, locale: null, dayBatches: null });
    const err = await send(m).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect((err as { code?: string }).code).toBe('ETIMEDOUT');
    expect(isPermanent(err)).toBe(false);
    expect((err as Error).message).toBe('The mail server did not finish in time');
    // The abandoned session is closed, not left to finish after the outbox has recorded the failure.
    expect(sockets).toHaveLength(1);
    await Promise.race([Promise.all(closed), new Promise((_, no) => setTimeout(() => no(new Error('client socket still open')), 2000))]);
  } finally {
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  }
}, 8000);
