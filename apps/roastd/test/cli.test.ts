import { expect, test } from 'vitest';
import type { Snapshot } from '@roast/protocol';
import { describeConnectError } from '@roast/protocol';
import { formatStatus, formatTick, parseCli, startBatchBody } from '../src/cli.js';

test.each([
  [[], { kind: 'help' }],
  [['--help'], { kind: 'help' }],
  [['run'], { kind: 'run' }],
  [['status'], { kind: 'status', json: false }],
  [['status', '--json'], { kind: 'status', json: true }],
  [['watch'], { kind: 'watch' }],
  [['ctl', 'start'], { kind: 'ctl-start' }],
  [['ctl', 'start', '--lot', 'Cau Dat', '--weight', '12.5'], { kind: 'ctl-start', lot: 'Cau Dat', weightKg: 12.5 }],
  [['ctl', 'mark', 'tp'], { kind: 'ctl', body: { cmd: 'mark', event: 'TP' } }],
  [['ctl', 'mark', 'dry'], { kind: 'ctl', body: { cmd: 'mark', event: 'DRY_END' } }],
  [['ctl', 'mark', 'fc'], { kind: 'ctl', body: { cmd: 'mark', event: 'FC' } }],
  [['ctl', 'mark', 'sc'], { kind: 'ctl', body: { cmd: 'mark', event: 'SC' } }],
  [['ctl', 'drop'], { kind: 'ctl', body: { cmd: 'drop' } }],
  [['ctl', 'abort'], { kind: 'ctl', body: { cmd: 'abort' } }],
  [['ctl', 'dismiss'], { kind: 'ctl', body: { cmd: 'dismiss_summary' } }],
  [['ctl', 'note', 'vàng', 'đều'], { kind: 'ctl', body: { cmd: 'note', text: 'vàng đều' } }],
  [['ctl', 'gas', '--gas', '60', '--air', '3'], { kind: 'ctl', body: { cmd: 'gas_air', gas: 60, air: 3, text: 'gas 60 / air 3' } }],
  [['ctl', 'gas', '--air', '4'], { kind: 'ctl', body: { cmd: 'gas_air', air: 4, text: 'air 4' } }],
  [['ctl', 'weight', 'PS-20261207-01', '12.9'], { kind: 'ctl', body: { cmd: 'set_roasted_weight', batchId: 'PS-20261207-01', kg: 12.9 } }],
  [['ctl', 'list'], { kind: 'ctl', body: { cmd: 'list_batches', limit: 20 } }],
  [['export', 'PS-20261207-01'], { kind: 'export', batchId: 'PS-20261207-01' }],
  [['backup'], { kind: 'backup' }],
  [['data-dir'], { kind: 'data-dir' }],
])('parseCli %j', (argv, expected) => {
  expect(parseCli(argv)).toEqual(expected);
});

test.each([
  [['launch']],
  [['ctl', 'mark', 'xx']],
  [['ctl', 'note']],
  [['ctl', 'gas']],
  [['ctl', 'weight', 'A', 'heavy']],
  [['ctl', 'start', '--weight', 'abc']],
  [['export']],
  [['export', 'A', 'B']],
  [['backup', 'now']],
])('parseCli rejects %j', (argv) => {
  expect(parseCli(argv).kind).toBe('error');
});

const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  state: 'DEVELOPMENT',
  phase: 'DEVELOPMENT',
  device: { status: 'ok', driver: 'simulator', profile: 'simulator', port: 'sim', lastReadingAt: 0 },
  batch: {
    id: 'PS-20261207-01', lot: 'Cau Dat', weightKg: 15, roastedKg: null, operator: 'Lan', profileId: 'simulator',
    chargeAt: 0, endedAt: null, status: 'roasting',
  },
  samples: [{ t: 522, bt: 201.4, et: 238, ror: 7.4 }],
  events: [],
  preview: [],
  overlay: null,
  defaults: { lot: 'Batch-2', weightKg: 15, species: null },
  clockSynced: true,
  locale: 'vi',
  setupComplete: true,
  email: { ready: false, defaultTo: null, queued: 0 },
  summary: null,
  channels: [],
  firstCrackC: null,
  dryEndC: 150,
  warnings: [],
  ...over,
});

test('formatStatus shows state, phase, batch id, device status and last BT', () => {
  const out = formatStatus(snap());
  expect(out).toContain('DEVELOPMENT');
  expect(out).toContain('PS-20261207-01');
  expect(out).toContain('ok');
  expect(out).toContain('simulator');
  expect(out).toContain('201.4');
  expect(out).toContain('08:42');
});

test('formatStatus when idle uses the preview and flags an unsynced clock', () => {
  const out = formatStatus(
    snap({ state: 'IDLE', phase: 'IDLE', batch: null, samples: [], preview: [{ at: 0, t: null, bt: 199.8, et: 230, ror: 0 }], clockSynced: false }),
  );
  expect(out).toContain('IDLE');
  expect(out).toContain('199.8');
  expect(out).toContain('CLOCK NOT SYNCED');
});

test('formatStatus has a mail line with the queue count', () => {
  expect(formatStatus(snap())).toContain('mail    0 queued');
  expect(formatStatus(snap({ email: { ready: true, defaultTo: null, queued: 3 } }))).toContain('mail    3 queued');
});

test('formatStatus prints each startup warning on its own line', () => {
  const out = formatStatus(snap({ warnings: ['unknown key mashine', 'machine profile "x" cannot be loaded'] }));
  expect(out).toContain('warning unknown key mashine');
  expect(out).toContain('warning machine profile "x" cannot be loaded');
  expect(formatStatus(snap())).not.toContain('warning');
});

test('formatTick shows signed RoR and elapsed MM:SS', () => {
  const device = snap().device;
  expect(
    formatTick({ type: 'tick', sample: { at: 0, t: 522, bt: 201.4, et: 238, ror: 7.4 }, state: 'DEVELOPMENT', phase: 'DEVELOPMENT', dtr: 0.14, device }),
  ).toBe('08:42  BT 201.4  ET 238.0  RoR +7.4  DEVELOPMENT  [ok]');
  expect(
    formatTick({ type: 'tick', sample: { at: 0, t: null, bt: null, et: null, ror: -3 }, state: 'IDLE', phase: 'IDLE', dtr: null, device: { ...device, status: 'no_signal' } }),
  ).toBe('--:--  BT —  ET —  RoR -3.0  IDLE  [no_signal]');
});

test('describeConnectError maps ENOENT, EACCES, protocol and other errors', () => {
  const p = '/run/roastd/roastd.sock';
  const coded = (code: string, message = 'boom') => Object.assign(new Error(message), { code });
  expect(describeConnectError(coded('ENOENT'), p)).toBe(`roastd is not running (socket ${p})`);
  expect(describeConnectError(coded('ECONNREFUSED'), p)).toBe(`roastd is not running (socket ${p})`);
  const denied = `permission denied on ${p}: add your user to the roastd group (sudo usermod -aG roastd $USER, then log in again)`;
  expect(describeConnectError(coded('EACCES'), p)).toBe(denied);
  expect(describeConnectError(coded('EPERM'), p)).toBe(denied);
  const proto = 'PROTOCOL_VERSION: server speaks protocol 2, client sent 1';
  expect(describeConnectError(new Error(proto), p)).toBe(`roastd and this CLI are different versions: ${proto}`);
  expect(describeConnectError(coded('EIO', 'disk on fire'), p)).toBe(`cannot reach roastd at ${p}: disk on fire`);
  expect(describeConnectError('weird', p)).toBe(`cannot reach roastd at ${p}: weird`);
});

test('ctl start charges with the remembered species, and leaves the field out when there is none', () => {
  const remembered = { lot: 'Cau Dat', weightKg: 15, species: 'arabica' as const };
  expect(startBatchBody({}, remembered)).toEqual({ cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15, species: 'arabica' });
  expect(startBatchBody({ lot: 'Lam Dong', weightKg: 12 }, remembered)).toEqual({
    cmd: 'start_batch', lot: 'Lam Dong', weightKg: 12, species: 'arabica',
  });
  const none = startBatchBody({}, { lot: 'Batch-2', weightKg: 15, species: null });
  expect(none).toEqual({ cmd: 'start_batch', lot: 'Batch-2', weightKg: 15 });
  expect('species' in none).toBe(false); // an absent field, not a null: the schema takes no null here
});
