import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { DEFAULT_ENGINE_OPTIONS } from '@roast/core';
import { en } from '@roast/i18n';
import type { EmailStatus } from '@roast/protocol';
import { loadConfig } from '../src/config.js';
import type { MailMessage } from '../src/mail/compose.js';
import { ReportMail } from '../src/mail/reportMail.js';
import { Recorder } from '../src/recorder.js';
import { Store } from '../src/store.js';
import { FakeClock, tempDir } from './helpers.js';

const T0 = new Date(2026, 11, 7, 8, 0, 0).getTime();
const SMTP = { host: 'smtp.example.com', port: 587, secure: false, user: 'r@example.com', from: 'r@example.com', password: 'pw-S3cret!' };
const MANAGER = 'manager@example.com';

const stores: Store[] = [];
afterEach(() => {
  while (stores.length) stores.pop()!.close();
});

function make({ manager = true, fails }: { manager?: boolean; fails?: string } = {}) {
  const dir = tempDir('roastd-mail-');
  const config = loadConfig(join(dir, 'none.yaml'));
  config.paths.logsDir = join(dir, 'logs');
  config.smtp = { ...SMTP, ...(manager && { managerTo: MANAGER }) };
  const store = Store.open(join(dir, 'roast.db'));
  stores.push(store);
  const recorder = new Recorder({ store, engine: DEFAULT_ENGINE_OPTIONS, profileId: 'test', defaultWeightKg: () => 15, prefix: () => 'PS', log: () => {} });
  const clock = new FakeClock(T0);
  const sent: MailMessage[] = [];
  const logs: string[] = [];
  const pushes: EmailStatus[] = [];
  const queueChanges = { n: 0 };
  const busy = { value: false };
  const mail = new ReportMail({
    store,
    settings: () => config,
    configDir: null,
    clock,
    canSend: () => !busy.value,
    exportsDone: async () => {},
    send: async (m) => {
      if (fails) throw new Error(fails);
      sent.push(m);
    },
    onStatus: (s) => pushes.push(s),
    onQueueChange: () => void queueChanges.n++,
    log: (m) => logs.push(m),
  });
  /** A dropped batch in the store, as the daemon leaves it. */
  const dropped = (at = T0): string => {
    const start = recorder.apply({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15 }, 'Lan', at);
    recorder.read({ bt: 100, et: 130 }, at + 1000);
    recorder.apply({ cmd: 'drop' }, 'Lan', at + 2000);
    recorder.apply({ cmd: 'dismiss_summary' }, 'Lan', at + 3000);
    return (start as { value: { reply: { batchId: string } } }).value.reply.batchId;
  };
  /** Until `n` mails have reached the fake server, and a moment more for one too many to show. */
  const settle = async (n: number) => {
    await vi.waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(n), { timeout: 10_000 });
    await new Promise((r) => setTimeout(r, 50));
  };
  return { config, store, mail, sent, logs, pushes, queueChanges, busy, dropped, settle };
}

test('the manager gets a dropped batch once, when its weight is saved', async () => {
  const m = make();
  const id = m.dropped();
  m.mail.dropped(id);
  expect(m.sent).toHaveLength(0);
  m.mail.weighed(id);
  await m.settle(1);
  m.mail.weighed(id);
  m.mail.charged();
  await m.settle(1);
  expect(m.sent.map((x) => x.to)).toEqual([MANAGER]);
});

test('the next charge sends what nobody weighed, once no batch is roasting', async () => {
  const m = make();
  m.mail.dropped(m.dropped());
  m.busy.value = true;
  m.mail.charged();
  expect(m.store.countQueuedEmails()).toBe(1);
  expect(m.sent).toHaveLength(0);
  m.busy.value = false;
  await m.mail.tick();
  await m.settle(1);
  expect(m.sent).toHaveLength(1);
});

test('batches dropped without a manager address are never swept up', async () => {
  const m = make({ manager: false });
  const id = m.dropped();
  m.mail.dropped(id);
  m.config.smtp!.managerTo = MANAGER;
  m.mail.charged();
  await m.settle(0);
  expect(m.store.countQueuedEmails()).toBe(0);
  expect(m.sent).toHaveLength(0);
});

test('a hand-sent report is queued, remembered and counted', async () => {
  const m = make({ manager: false });
  const id = m.dropped();
  m.busy.value = true;
  expect(m.mail.queue(id, 'buyer@example.com')).toMatchObject({ ok: true });
  expect(m.mail.status()).toEqual({ ready: true, defaultTo: 'buyer@example.com', queued: 1 });
  expect(m.queueChanges.n).toBe(1);
  expect(m.mail.queue('nope', 'buyer@example.com')).toMatchObject({ ok: false, code: 'NOT_FOUND' });
});

test('nothing is sent or tested while email is not set up', async () => {
  const m = make();
  const id = m.dropped();
  delete m.config.smtp!.password;
  const off = { ok: false, reason: 'email_not_set_up' };
  expect(m.mail.queue(id, 'buyer@example.com')).toMatchObject(off);
  expect(await m.mail.test('buyer@example.com')).toMatchObject(off);
  expect(m.mail.status().ready).toBe(false);
});

test('a failed test mail is reported without the password', async () => {
  const m = make({ fails: `535 bad login ${SMTP.password}` });
  const r = await m.mail.test('buyer@example.com');
  expect(r).toMatchObject({ ok: false, code: 'INTERNAL' });
  expect(JSON.stringify([r, m.logs])).not.toContain(SMTP.password);
});

test('a queued report keeps its own language; one with none takes the roastery language when it is sent', async () => {
  const m = make({ manager: false });
  m.config.locale = 'vi';
  m.busy.value = true;
  const id = m.dropped();
  m.mail.queue(id, 'vi@example.com', 'vi');
  m.mail.queue(id, 'default@example.com');
  m.config.locale = 'en';
  m.busy.value = false;
  await m.mail.tick();
  await m.settle(2);
  const subject = (to: string) => m.sent.find((x) => x.to === to)!.subject;
  expect(subject('vi@example.com')).toContain('Báo cáo mẻ rang');
  expect(subject('default@example.com')).toContain('Roast report');
});

test('the test mail is written in the language asked for', async () => {
  const m = make();
  m.config.locale = 'vi';
  await m.mail.test('a@example.com', 'en');
  expect(m.sent.at(-1)!.subject).toContain(en['mail.testSubject']);
});
