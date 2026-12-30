import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type { Result } from '@roast/core';
import { encode, PROTOCOL_VERSION, RoastdClient, type EmailStatus } from '@roast/protocol';
import { loadConfig } from '../src/config.js';
import { Roastd } from '../src/daemon.js';
import type { MailMessage } from '../src/mail/compose.js';
import { startServer, type ServerHandle } from '../src/server.js';
import { Store } from '../src/store.js';
import { FakeClock, ScriptedDriver, TEST_PROFILE, tempDir, testSocketPath } from './helpers.js';

// 2026-12-07 08:00 local time
const T0 = new Date(2026, 11, 7, 8, 0, 0).getTime();
const PASSWORD = 'pw-S3cret!xyz';
const SMTP = { host: 'smtp.example.com', port: 587, secure: false, user: 'roastery@example.com', from: 'roastery@example.com' };

// real time: background work (exports, sends) is slower while the whole suite runs
const waitFor = <T>(fn: () => T | Promise<T>) => vi.waitFor(fn, { timeout: 10_000 });
vi.setConfig({ testTimeout: 20_000 });

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

type Send = (m: MailMessage) => Promise<void>;

/** A daemon over a temp dir, with the smtp settings and an injected `send`. Stopped after the test. */
function make(opts: { send?: Send; smtp?: boolean | 'no-password'; logsDir?: string; settings?: boolean } = {}) {
  const dir = tempDir('roastd-email-');
  const clock = new FakeClock(T0);
  const config = loadConfig(join(dir, 'none.yaml'));
  config.paths.dataDir = dir;
  config.paths.logsDir = opts.logsDir ?? join(dir, 'roast-logs'); // never the real ~/roast-logs
  config.roastery = { name: 'Phước Sơn', prefix: 'PS' };
  if (opts.smtp !== false) config.smtp = opts.smtp === 'no-password' ? { ...SMTP } : { ...SMTP, password: PASSWORD };
  const store = Store.open(join(dir, 'roast.db'));
  const sent: MailMessage[] = [];
  const logs: string[] = [];
  const send: Send = opts.send ?? (async (m) => void sent.push(m));
  const daemon = new Roastd({
    config, store, driver: new ScriptedDriver(clock), profile: TEST_PROFILE, clock,
    clockSynced: async () => true, requestExit: () => {}, log: (m) => logs.push(m), send,
    ...(opts.settings ? { configFile: join(dir, 'config.yaml'), profiles: [TEST_PROFILE] } : {}),
  });
  const pushes: EmailStatus[] = [];
  daemon.on('email_status', (m) => pushes.push(m));
  cleanups.push(() => store.close(), () => daemon.stop()); // runs in reverse: stop, then close
  return { dir, clock, config, configFile: join(dir, 'config.yaml'), store, daemon, sent, logs, pushes, logsDir: config.paths.logsDir };
}
type Made = ReturnType<typeof make>;

const okValue = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
};

/** Starts the daemon, rolls a two second batch and drops it. Waits until the background export has written its files. */
async function droppedBatch(m: Made): Promise<string> {
  await m.daemon.start();
  const { batchId } = okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan')) as { batchId: string };
  await m.clock.advance(3000);
  okValue(await m.daemon.handle({ cmd: 'drop' }, 'Lan'));
  await waitFor(() => expect(existsSync(join(m.logsDir, `${batchId}.png`))).toBe(true));
  return batchId;
}

const sentPush = (m: Made, status: EmailStatus['status']) => m.pushes.some((p) => p.status === status);

test('email needs smtp', async () => {
  const none = make({ smtp: false });
  const id = await droppedBatch(none);
  expect(await none.daemon.handle({ cmd: 'email', batchId: id, to: 'a@b.co' }, 'Lan')).toEqual({
    ok: false, code: 'INVALID_STATE', message: 'email is not set up', reason: 'email_not_set_up',
  });
  expect(await none.daemon.handle({ cmd: 'test_email', to: 'a@b.co' }, 'Lan')).toEqual({
    ok: false, code: 'INVALID_STATE', message: 'email is not set up', reason: 'email_not_set_up',
  });
  const noPassword = make({ smtp: 'no-password' });
  const id2 = await droppedBatch(noPassword);
  expect(await noPassword.daemon.handle({ cmd: 'email', batchId: id2, to: 'a@b.co' }, 'Lan')).toMatchObject({
    ok: false, code: 'INVALID_STATE', message: 'email is not set up', reason: 'email_not_set_up',
  });
  expect(none.store.countQueuedEmails() + noPassword.store.countQueuedEmails()).toBe(0);
  expect(none.sent).toHaveLength(0);
});

test('a display-name smtp.from, as a deployed config may hold, leaves email off until update_settings fixes it', async () => {
  const m = make({ settings: true });
  const bad = 'Phuoc Son <roastery@example.com>';
  m.config.smtp = { ...SMTP, from: bad, password: PASSWORD }; // what loadConfig now yields from such a file
  writeFileSync(m.configFile, `smtp:\n  host: ${SMTP.host}\n  port: ${SMTP.port}\n  secure: false\n  user: ${SMTP.user}\n  from: "${bad}"\n  password: ${PASSWORD}\n`);
  const id = await droppedBatch(m);
  const off = { ok: false, code: 'INVALID_STATE', message: 'email is not set up', reason: 'email_not_set_up' };
  expect(m.daemon.snapshot().email.ready).toBe(false);
  expect(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'a@b.co' }, 'Lan')).toEqual(off);
  expect(await m.daemon.handle({ cmd: 'test_email', to: 'a@b.co' }, 'Lan')).toEqual(off);

  const refused = await m.daemon.handle({ cmd: 'update_settings', patch: { smtp: { from: 'Other <o@example.com>' } } }, 'Lan');
  expect(refused).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
  expect((refused as { message: string }).message).toMatch(/smtp\.from/);
  expect(m.daemon.snapshot().email.ready).toBe(false);

  okValue(await m.daemon.handle({ cmd: 'update_settings', patch: { smtp: { from: 'roastery@example.com' } } }, 'Lan'));
  expect(m.daemon.snapshot().email.ready).toBe(true);
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'a@b.co' }, 'Lan'));
  await waitFor(() => expect(sentPush(m, 'sent')).toBe(true));
});

test('email needs a dropped batch', async () => {
  const m = make();
  await m.daemon.start();
  expect(await m.daemon.handle({ cmd: 'email', batchId: 'PS-nope', to: 'a@b.co' }, 'Lan')).toMatchObject({
    ok: false, code: 'NOT_FOUND',
  });
  const { batchId } = okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  expect(await m.daemon.handle({ cmd: 'email', batchId, to: 'a@b.co' }, 'Lan')).toMatchObject({ ok: false, code: 'INVALID_STATE' });
  await m.clock.advance(2000);
  okValue(await m.daemon.handle({ cmd: 'abort' }, 'Lan'));
  expect(await m.daemon.handle({ cmd: 'email', batchId, to: 'a@b.co' }, 'Lan')).toMatchObject({ ok: false, code: 'INVALID_STATE' });
  expect(m.store.countQueuedEmails()).toBe(0);
});

test('email says so when too many were queued in the last hour', async () => {
  const m = make();
  const id = await droppedBatch(m);
  for (let i = 0; i < 30; i++) m.store.enqueueEmail(id, 'x@y.co', m.clock.now());
  expect(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'a@b.co' }, 'Lan')).toEqual({
    ok: false, code: 'BAD_REQUEST', message: 'too many emails in the last hour', reason: 'email_rate_limit',
  });
});

test('email queues and sends', async () => {
  const m = make();
  const id = await droppedBatch(m);
  const r = okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'customer@example.com' }, 'Lan')) as { outboxId: number };
  expect(r.outboxId).toBeGreaterThan(0);
  await waitFor(() => expect(sentPush(m, 'sent')).toBe(true));
  expect(m.pushes.map((p) => p.status)).toEqual(['sending', 'sent']);
  expect(m.pushes[1]).toMatchObject({ outboxId: r.outboxId, batchId: id, to: 'customer@example.com' });
  expect(m.sent).toHaveLength(1);
  expect(m.sent[0]!.to).toBe('customer@example.com');
  expect(m.sent[0]!.from).toContain('roastery@example.com');
  expect(m.sent[0]!.attachments.map((a) => a.filename)).toEqual([`${id}-chart.png`, `${id}.png`, `${id}.csv`]);
  expect(m.store.countQueuedEmails()).toBe(0);
});

test('email rebuilds missing attachments', async () => {
  const m = make();
  const id = await droppedBatch(m);
  for (const ext of ['png', 'csv', 'json']) rmSync(join(m.logsDir, `${id}.${ext}`));
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'customer@example.com' }, 'Lan'));
  await waitFor(() => expect(sentPush(m, 'sent')).toBe(true));
  const [, png, csv] = m.sent[0]!.attachments;
  expect(png).toMatchObject({ filename: `${id}.png`, contentType: 'image/png' });
  expect((png!.content as Buffer).subarray(1, 4).toString()).toBe('PNG');
  expect(csv).toMatchObject({ filename: `${id}.csv` });
  expect(String(csv!.content).length).toBeGreaterThan(0);
  // the rebuilt files are written back, so the next send (or a retry) does not render again
  await waitFor(() => expect(readdirSync(m.logsDir).sort()).toEqual([`${id}.csv`, `${id}.png`]));
  expect(String(readFileSync(join(m.logsDir, `${id}.csv`)))).toBe(String(csv!.content));
  expect(readFileSync(join(m.logsDir, `${id}.png`)).equals(png!.content as Buffer)).toBe(true);
});

test('a failed write-back of rebuilt files is logged and the mail still goes out', async () => {
  const m = make();
  const id = await droppedBatch(m);
  for (const ext of ['png', 'csv', 'json']) rmSync(join(m.logsDir, `${id}.${ext}`));
  rmSync(m.logsDir, { recursive: true });
  writeFileSync(m.logsDir, ''); // a file where the folder was: nothing can be written back
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'customer@example.com' }, 'Lan'));
  await waitFor(() => expect(sentPush(m, 'sent')).toBe(true));
  expect(m.sent[0]!.attachments).toHaveLength(3);
  expect(m.logs.some((l) => l.startsWith('write-back'))).toBe(true);
});

test('a mail queued during a roast waits for the batch to end, and is not rendered meanwhile', async () => {
  const m = make();
  const id = await droppedBatch(m); // batch A, dropped
  for (const ext of ['png', 'csv']) rmSync(join(m.logsDir, `${id}.${ext}`)); // sending A would render the chart
  const { batchId: b } = okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'B', weightKg: 15 }, 'Lan')) as { batchId: string };
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'customer@example.com' }, 'Lan'));
  await m.clock.advance(31_000); // two worker ticks while ROASTING
  expect(m.sent).toHaveLength(0);
  expect(m.pushes).toEqual([]);
  expect(m.store.countQueuedEmails()).toBe(1);
  expect(existsSync(join(m.logsDir, `${id}.png`))).toBe(false);

  okValue(await m.daemon.handle({ cmd: 'drop' }, 'Lan')); // batch B ends: SUMMARY
  expect(b).not.toBe(id);
  await m.clock.advance(16_000);
  await waitFor(() => expect(sentPush(m, 'sent')).toBe(true));
  expect(m.sent).toHaveLength(1);
  expect(m.store.countQueuedEmails()).toBe(0);
});

test('email works when the logs folder cannot exist', async () => {
  const blocker = join(tempDir('roastd-email-nolog-'), 'file-not-dir');
  writeFileSync(blocker, ''); // a file where the folder should be: the export cannot write
  const m = make({ logsDir: join(blocker, 'logs') });
  await m.daemon.start();
  const { batchId } = okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await m.clock.advance(2000);
  okValue(await m.daemon.handle({ cmd: 'drop' }, 'Lan'));
  okValue(await m.daemon.handle({ cmd: 'email', batchId, to: 'customer@example.com' }, 'Lan'));
  await waitFor(() => expect(sentPush(m, 'sent')).toBe(true));
  expect(m.sent[0]!.attachments).toHaveLength(3);
  await waitFor(() => expect(m.logs.some((l) => l.startsWith('export '))).toBe(true)); // the failed export was logged, the drop stood
});

test('a sent mail sends a fresh snapshot with the queue count', async () => {
  const m = make();
  const id = await droppedBatch(m);
  const snaps: number[] = [];
  m.daemon.on('snapshot', (s) => snaps.push(s.snapshot.email.queued));
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'customer@example.com' }, 'Lan'));
  await waitFor(() => expect(sentPush(m, 'sent')).toBe(true));
  expect(snaps.at(-1)).toBe(0);
});

test('last recipient becomes the default', async () => {
  const m = make();
  const id = await droppedBatch(m);
  expect(m.daemon.snapshot().email.defaultTo).toBeNull();
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'first@example.com' }, 'Lan'));
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'second@example.com' }, 'Lan'));
  expect(m.daemon.snapshot().email.defaultTo).toBe('second@example.com');
  await waitFor(() => expect(m.pushes.filter((p) => p.status === 'sent')).toHaveLength(2));
});

test('a failing mail pushes retrying with a redacted error, and the queue count stays', async () => {
  const m = make({ send: async () => { throw new Error(`connect failed for ${PASSWORD}`); } });
  const id = await droppedBatch(m);
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'customer@example.com' }, 'Lan'));
  await waitFor(() => expect(sentPush(m, 'retrying')).toBe(true));
  expect(m.pushes.find((p) => p.status === 'retrying')!.error).toBe('connect failed for ***');
  expect(m.daemon.snapshot().email.queued).toBe(1);
});

test('test_email sends at once and returns null', async () => {
  const m = make();
  await m.daemon.start();
  expect(await m.daemon.handle({ cmd: 'test_email', to: 'owner@example.com' }, 'Lan')).toEqual({ ok: true, value: null });
  expect(m.sent).toHaveLength(1);
  expect(m.sent[0]).toMatchObject({ to: 'owner@example.com', attachments: [] });
  expect(m.store.countQueuedEmails()).toBe(0);
  expect(m.pushes).toEqual([]); // outside the queue: no email_status
});

test('test_email reports a redacted failure', async () => {
  const m = make({ send: async () => { throw Object.assign(new Error(`535 bad login ${PASSWORD} for user`), { code: 'EAUTH' }); } });
  await m.daemon.start();
  const r = await m.daemon.handle({ cmd: 'test_email', to: 'owner@example.com' }, 'Lan');
  expect(r).toEqual({ ok: false, code: 'INTERNAL', message: '535 bad login *** for user' });
  expect(JSON.stringify(r)).not.toContain(PASSWORD);
  expect(m.logs.join('\n')).not.toContain(PASSWORD);
});

test('test_email gives up after 45 seconds', async () => {
  const m = make({ send: () => new Promise<void>(() => {}) });
  await m.daemon.start();
  let result: Result<unknown> | undefined;
  const pending = m.daemon.handle({ cmd: 'test_email', to: 'owner@example.com' }, 'Lan').then((r) => (result = r));
  await m.clock.advance(44_000);
  expect(result).toBeUndefined();
  await m.clock.advance(1000);
  await pending;
  expect(result).toMatchObject({ ok: false, code: 'INTERNAL' });
  expect((result as { message: string }).message).toMatch(/45 seconds/);
});

test('the worker ticks every 15 seconds and a stopped daemon leaves no timer', async () => {
  const m = make();
  const id = await droppedBatch(m);
  m.store.enqueueEmail(id, 'waiting@example.com', m.clock.now());
  await m.clock.advance(11_000); // 14 s after the start
  expect(m.sent).toHaveLength(0);
  await m.clock.advance(2000); // 16 s
  await waitFor(() => expect(m.sent).toHaveLength(1));
  expect(m.sent[0]!.to).toBe('waiting@example.com');
  await m.daemon.stop();
  expect(m.clock.pending()).toBe(0);
});

test('a mail left sending by a stopped daemon is sent after the restart', async () => {
  const m = make();
  const id = await droppedBatch(m);
  const row = m.store.enqueueEmail(id, 'waiting@example.com', m.clock.now());
  m.store.updateEmail(row, { status: 'sending' });
  await m.daemon.stop();
  await m.daemon.start();
  await m.clock.advance(15_000);
  await waitFor(() => expect(m.sent).toHaveLength(1));
});

test('the password is never in a push or result', async () => {
  const m = make({ send: async () => { throw Object.assign(new Error(`451 try later, login ${PASSWORD} refused`), { responseCode: 451 }); } });
  const id = await droppedBatch(m);
  const path = testSocketPath();
  const server: ServerHandle = await startServer(m.daemon, path);
  cleanups.push(() => server.close());

  // every byte the server writes to this client: welcome, snapshots, pushes and command results
  let wire = '';
  const socket = createConnection(path);
  socket.setEncoding('utf8');
  socket.on('data', (d: string) => (wire += d));
  socket.on('error', () => {});
  cleanups.push(() => void socket.destroy());
  socket.write(encode({ type: 'hello', protocolVersion: PROTOCOL_VERSION, client: 'raw', user: 'roast' }));
  await waitFor(() => expect(wire).toContain('"type":"snapshot"'));

  const call = (n: number, body: object) => socket.write(JSON.stringify({ type: 'cmd', id: String(n), body }) + '\n');
  call(1, { cmd: 'email', batchId: id, to: 'customer@example.com' });
  call(2, { cmd: 'test_email', to: 'owner@example.com' });
  call(3, { cmd: 'get_settings' });
  await waitFor(() => expect(wire).toContain('"id":"3"'));
  await waitFor(() => expect(wire).toContain('"status":"retrying"'));

  expect(wire).toContain('"id":"2","ok":false'); // the test mail failed, so its error text really was exercised
  expect(wire).toContain('login ***'); // redaction ran
  expect(wire).not.toContain(PASSWORD);
  expect(wire).not.toContain(encodeURIComponent(PASSWORD));
  expect(m.logs.join('\n')).not.toContain(PASSWORD);
  expect(JSON.stringify(m.daemon.snapshot())).not.toContain(PASSWORD);
});

test('a test_email that never settles does not hold up a drop, and a second one is refused', async () => {
  let calls = 0;
  const m = make({ send: () => { calls++; return new Promise<void>(() => {}); } });
  await m.daemon.start();
  const { batchId } = okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  const path = testSocketPath();
  const server: ServerHandle = await startServer(m.daemon, path);
  cleanups.push(() => server.close());
  const a = await RoastdClient.connect(path, { client: 'test', user: 'roast' });
  const b = await RoastdClient.connect(path, { client: 'test', user: 'roast' });
  cleanups.push(() => a.close(), () => b.close());

  const first = a.send({ cmd: 'test_email', to: 'owner@example.com' });
  await waitFor(() => expect(calls).toBe(1));
  await m.clock.advance(10_000);
  const drop = await b.send({ cmd: 'drop' }); // would wait 45 s behind the test mail
  expect(drop.ok).toBe(true);
  expect(m.store.getBatch(batchId)!.meta.endedAt).toBe(m.clock.now());

  expect(await b.send({ cmd: 'test_email', to: 'owner@example.com' })).toEqual({
    ok: false, code: 'BAD_REQUEST', message: 'a test email is already being sent',
  });
  expect(calls).toBe(1);

  await m.clock.advance(35_000);
  expect(await first).toMatchObject({ ok: false, code: 'INTERNAL' });
  // the slot is free again
  const again = a.send({ cmd: 'test_email', to: 'owner@example.com' });
  await waitFor(() => expect(calls).toBe(2));
  await m.clock.advance(45_000);
  expect(await again).toMatchObject({ ok: false, code: 'INTERNAL' });
});

test('a mail queued while another is being sent goes out in the same run, without the timer', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const to: string[] = [];
  const m = make({ send: async (msg) => { to.push(msg.to); if (to.length === 1) await gate; } });
  const id = await droppedBatch(m);
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'first@example.com' }, 'Lan'));
  await waitFor(() => expect(to).toEqual(['first@example.com']));
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'second@example.com' }, 'Lan'));
  release();
  await waitFor(() => expect(to).toEqual(['first@example.com', 'second@example.com']));
});

test('a queued mail shows in the snapshot of other clients at once', async () => {
  const m = make({ send: () => new Promise<void>(() => {}) });
  const id = await droppedBatch(m);
  const snaps: Array<{ queued: number; defaultTo: string | null }> = [];
  m.daemon.on('snapshot', (s) => snaps.push(s.snapshot.email));
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'customer@example.com' }, 'Lan'));
  expect(snaps[0]).toEqual({ ready: true, queued: 1, defaultTo: 'customer@example.com' });
});

test('errors are redacted with the password the send used, even if the setting changed meanwhile', async () => {
  const swap = (m: Made) => { m.config.smtp = { ...SMTP, password: 'newer-password' }; };
  const holder: { m?: Made } = {};
  const m = make({ send: async () => { swap(holder.m!); throw new Error(`login ${PASSWORD} refused`); } });
  holder.m = m;
  await m.daemon.start();
  const r = await m.daemon.handle({ cmd: 'test_email', to: 'owner@example.com' }, 'Lan');
  expect(r).toEqual({ ok: false, code: 'INTERNAL', message: 'login *** refused' });

  const q = make({ send: async () => { swap(holder.m!); throw new Error(`login ${PASSWORD} refused`); } });
  holder.m = q;
  const id = await droppedBatch(q);
  okValue(await q.daemon.handle({ cmd: 'email', batchId: id, to: 'customer@example.com' }, 'Lan'));
  await waitFor(() => expect(sentPush(q, 'retrying')).toBe(true));
  expect(q.pushes.find((p) => p.status === 'retrying')!.error).toBe('login *** refused');
  expect(q.logs.join(' | ')).not.toContain(PASSWORD);
});

test('stop() waits for the export of a drop that has just happened', async () => {
  const m = make();
  await m.daemon.start();
  const { batchId } = okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await m.clock.advance(3000);
  okValue(await m.daemon.handle({ cmd: 'drop' }, 'Lan'));
  await m.daemon.stop(); // no waiting for the files first: a restart deferred during the roast fires right here
  expect(readdirSync(m.logsDir).sort()).toEqual([`${batchId}.csv`, `${batchId}.json`, `${batchId}.png`]); // and no .tmp file
});

test('a log function that throws cannot poison the export chain or stop()', async () => {
  const blocker = join(tempDir('roastd-email-nolog-'), 'file-not-dir');
  writeFileSync(blocker, ''); // the export cannot write, so it logs
  const m = make({ logsDir: join(blocker, 'logs') });
  (m.daemon as unknown as { deps: { log: (s: string) => void } }).deps.log = () => { throw new Error('log is broken'); };
  await m.daemon.start().catch(() => {});
  const { batchId } = okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'A', weightKg: 15 }, 'Lan')) as { batchId: string };
  await m.clock.advance(2000);
  okValue(await m.daemon.handle({ cmd: 'drop' }, 'Lan'));
  await expect(m.daemon.stop()).resolves.toBeUndefined();
  expect(m.store.getBatch(batchId)!.meta.status).toBe('dropped');
});

// ---- the automatic report to the manager -------------------------------------

const MANAGER = 'boss@example.com';

/** Another batch on a started daemon, dropped after two seconds. */
async function roll(m: Made, lot = 'Cau Dat'): Promise<string> {
  const { batchId } = okValue(await m.daemon.handle({ cmd: 'start_batch', lot, weightKg: 15 }, 'Lan')) as { batchId: string };
  await m.clock.advance(3000);
  okValue(await m.daemon.handle({ cmd: 'drop' }, 'Lan'));
  await waitFor(() => expect(existsSync(join(m.logsDir, `${batchId}.png`))).toBe(true));
  return batchId;
}

const weigh = async (m: Made, batchId: string, kg = 12.6) =>
  okValue(await m.daemon.handle({ cmd: 'set_roasted_weight', batchId, kg }, 'Lan'));

function makeManaged(opts: Parameters<typeof make>[0] = {}) {
  const m = make(opts);
  if (m.config.smtp) m.config.smtp.managerTo = MANAGER;
  return m;
}

test('without a manager address nothing is sent by itself', async () => {
  const m = make();
  await m.daemon.start();
  const id = await roll(m);
  await weigh(m, id);
  await roll(m);
  expect(m.store.countEmailsSince(0)).toBe(0);
});

test('the manager gets a batch once, when its roasted weight is saved', async () => {
  const m = makeManaged();
  await m.daemon.start();
  const id = await roll(m);
  expect(m.store.countEmailsSince(0)).toBe(0);
  await weigh(m, id);
  await waitFor(() => expect(sentPush(m, 'sent')).toBe(true));
  expect(m.sent[0]!.to).toBe(MANAGER);
  expect(m.sent[0]!.text).toContain('Người rang: Lan');
  expect(m.sent[0]!.text).toContain('Cân ra: 12,6 kg');
  expect(m.daemon.snapshot().email.defaultTo).toBeNull(); // the manual box does not remember the manager

  await weigh(m, id, 12.5);
  await roll(m);
  expect(m.store.countEmailsSince(0)).toBe(1);
});

test('a batch nobody weighed goes when the next one starts, and leaves once that roast ends', async () => {
  const m = makeManaged();
  await m.daemon.start();
  const first = await roll(m);
  okValue(await m.daemon.handle({ cmd: 'dismiss_summary' }, 'Lan'));
  okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan'));
  expect(m.store.countQueuedEmails()).toBe(1);
  await m.clock.advance(3000);
  expect(m.sent).toHaveLength(0); // held while roasting
  okValue(await m.daemon.handle({ cmd: 'drop' }, 'Lan'));
  await m.clock.advance(60_000);
  await waitFor(() => expect(m.sent).toHaveLength(1));
  expect(m.sent[0]!.subject).toContain(first);
});

test('batches dropped before the address was set are never swept up', async () => {
  const m = make();
  await m.daemon.start();
  const old = await roll(m);
  m.config.smtp!.managerTo = MANAGER;
  await weigh(m, old);
  await roll(m);
  expect(m.store.countEmailsSince(0)).toBe(0);
});

test('the manager note is saved together with the Drop, so a power cut cannot come between them', async () => {
  const m = makeManaged();
  await m.daemon.start();
  let inTransaction = false;
  const noted: boolean[] = [];
  const transaction = m.store.transaction.bind(m.store);
  const setSetting = m.store.setSetting.bind(m.store);
  m.store.transaction = <T>(fn: () => T): T =>
    transaction(() => {
      inTransaction = true;
      try {
        return fn();
      } finally {
        inTransaction = false;
      }
    });
  m.store.setSetting = (key, value) => {
    if (key === 'managerPending') noted.push(inTransaction);
    setSetting(key, value);
  };
  const id = await roll(m);
  expect(noted).toEqual([true]);
  expect(m.store.getSetting<string[]>('managerPending')).toEqual([id]);
});

test('a full hour keeps the batch waiting and does not fail the weight', async () => {
  const m = makeManaged();
  await m.daemon.start();
  const id = await roll(m);
  for (let i = 0; i < 30; i++) m.store.enqueueEmail(id, 'x@y.co', m.clock.now());
  await weigh(m, id);
  expect(m.logs.some((l) => l.includes('manager mail not queued'))).toBe(true);
  expect(m.store.getSetting<string[]>('managerPending')).toEqual([id]);
});

test('a hand-sent report to someone else leaves out who roasted', async () => {
  const m = makeManaged();
  await m.daemon.start();
  const id = await roll(m);
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'buyer@example.com' }, 'Lan'));
  await waitFor(() => expect(m.sent).toHaveLength(1));
  expect(m.sent[0]!.text).not.toContain('Lan');
  okValue(await m.daemon.handle({ cmd: 'email', batchId: id, to: 'BOSS@example.com' }, 'Lan'));
  await waitFor(() => expect(m.sent).toHaveLength(2));
  expect(m.sent[1]!.text).toContain('Người rang: Lan');
});

test('the manager address is saved, checked and cleared through the settings', async () => {
  const m = make({ settings: true });
  writeFileSync(m.configFile, `smtp:\n  host: ${SMTP.host}\n  port: ${SMTP.port}\n  secure: false\n  user: ${SMTP.user}\n  from: ${SMTP.from}\n  password: ${PASSWORD}\n`);
  await m.daemon.start();
  const set = (managerTo: string) => m.daemon.handle({ cmd: 'update_settings', patch: { smtp: { managerTo } } }, 'Lan');
  expect(await set('not an address')).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
  okValue(await set(MANAGER)); // no password needed: the mail server is the same
  expect(readFileSync(m.configFile, 'utf8')).toContain(`managerTo: ${MANAGER}`);
  const saved = okValue(await m.daemon.handle({ cmd: 'get_settings' }, 'Lan')) as { smtp: { managerTo?: string } };
  expect(saved.smtp.managerTo).toBe(MANAGER);
  // A change that does not name the manager, keeps the address.
  okValue(await m.daemon.handle({ cmd: 'update_settings', patch: { smtp: { defaultTo: 'other@example.com' } } }, 'Lan'));
  expect(readFileSync(m.configFile, 'utf8')).toContain(`managerTo: ${MANAGER}`);
  okValue(await set(''));
  expect(readFileSync(m.configFile, 'utf8')).not.toContain('managerTo');
  expect(readFileSync(m.configFile, 'utf8')).toContain(PASSWORD);
});

test('a day report is one mail about all its batches, written when it leaves', async () => {
  const m = make();
  const id = await droppedBatch(m);
  okValue(await m.daemon.handle({ cmd: 'start_batch', lot: 'Honey <b>', weightKg: 10 }, 'Lan'));
  await m.clock.advance(3000);
  okValue(await m.daemon.handle({ cmd: 'abort' }, 'Lan'));
  okValue(await m.daemon.handle({ cmd: 'set_roasted_weight', batchId: id, kg: 12 }, 'Lan'));
  const second = id.replace(/01$/, '02');
  okValue(await m.daemon.handle({ cmd: 'email_day', batchIds: [id, second], to: 'a@b.co', locale: 'vi' }, 'Lan'));
  await waitFor(() => expect(m.sent).toHaveLength(1));
  const mail = m.sent[0]!;
  expect(mail.subject).toBe('Phước Sơn · Báo cáo ngày rang 07/12/2026');
  for (const s of ['1 mẻ tốt, 1 mẻ hỏng', 'Cân ra: 12,0 kg', 'Hao hụt: 20,0%', 'Nổ lần 1: Không rõ', 'Mẻ hỏng']) expect(mail.text).toContain(s);
  expect(mail.html).toContain('Honey &lt;b&gt;');
  await waitFor(() => expect(m.pushes.at(-1)).toMatchObject({ status: 'sent', batchId: `${id}…02` }));
});

test('a day report needs batches that exist and one that was dropped', async () => {
  const m = make();
  const id = await droppedBatch(m);
  expect(await m.daemon.handle({ cmd: 'email_day', batchIds: [id, 'PS-1'], to: 'a@b.co' }, 'Lan')).toMatchObject({ ok: false, code: 'NOT_FOUND' });
});
