import { expect, test } from 'vitest';
import { PIN_GATED_COMMANDS, PROTOCOL_VERSION, isEmailAddress, parseClientMessage } from '@roast/protocol';

test('parses a valid cmd', () => {
  expect(parseClientMessage('{"type":"cmd","id":"1","body":{"cmd":"mark","event":"FC"}}')).toEqual({
    ok: true,
    msg: { type: 'cmd', id: '1', body: { cmd: 'mark', event: 'FC' } },
  });
});

test('parses hello with optional operator', () => {
  const r = parseClientMessage('{"type":"hello","protocolVersion":4,"client":"tui","user":"roast","operator":"Lan"}');
  expect(r.ok && r.msg.type).toBe('hello');
});

test('rejects unknown mark and returns the id when present', () => {
  expect(parseClientMessage('{"type":"cmd","id":"7","body":{"cmd":"mark","event":"XX"}}')).toEqual({
    ok: false,
    id: '7',
    message: expect.any(String),
  });
});

test('rejects out-of-range values', () => {
  expect(parseClientMessage('{"type":"cmd","id":"2","body":{"cmd":"start_batch","lot":"","weightKg":15}}').ok).toBe(false);
  expect(parseClientMessage('{"type":"cmd","id":"3","body":{"cmd":"start_batch","lot":"A","weightKg":500}}').ok).toBe(false);
  const longNote = JSON.stringify({ type: 'cmd', id: '4', body: { cmd: 'note', text: 'x'.repeat(501) } });
  expect(parseClientMessage(longNote).ok).toBe(false);
});

test('rejects unknown commands', () => {
  expect(parseClientMessage('{"type":"cmd","id":"5","body":{"cmd":"launch_rocket"}}')).toMatchObject({ ok: false, id: '5' });
});

test('protocol is v5', () => {
  expect(PROTOCOL_VERSION).toBe(5);
});

test('start_batch accepts a species and rejects an unknown one', () => {
  const start = (extra: object) => parseClientMessage(cmdLine({ cmd: 'start_batch', lot: 'A', weightKg: 15, ...extra }));
  for (const species of ['robusta', 'arabica', 'liberica']) {
    expect(start({ species }), species).toEqual({
      ok: true,
      msg: { type: 'cmd', id: '1', body: { cmd: 'start_batch', lot: 'A', weightKg: 15, species } },
    });
  }
  expect(start({}).ok).toBe(true); // a client with no species still charges
  for (const bad of ['excelsa', 'Robusta', '', null, 3]) expect(start({ species: bad }).ok, String(bad)).toBe(false);
});

test('parses list_machines', () => {
  expect(parseClientMessage('{"type":"cmd","id":"1","body":{"cmd":"list_machines"}}').ok).toBe(true);
});

test('parses get_settings and a full settings patch', () => {
  expect(parseClientMessage('{"type":"cmd","id":"1","body":{"cmd":"get_settings"}}').ok).toBe(true);
  const patch = {
    locale: 'en',
    roastery: { name: 'Phước Sơn', prefix: 'PSC', address: 'a', contact: 'c', logo: '~/.config/roastd/logo.png' },
    machine: { profile: 'simulator', port: 'sim' },
    batch: { defaultWeightKg: 15, dryEndC: 150, rorWindowSec: 30, tpRiseC: 1, tpConsecutive: 5 },
    smtp: { host: 'h', port: 587, secure: false, user: 'u', from: 'a@b.c', defaultTo: 'd@e.f' },
    smtpPassword: 'pw',
  };
  const r = parseClientMessage(JSON.stringify({ type: 'cmd', id: '2', body: { cmd: 'update_settings', patch } }));
  expect(r).toEqual({ ok: true, msg: { type: 'cmd', id: '2', body: { cmd: 'update_settings', patch } } });
  expect(parseClientMessage('{"type":"cmd","id":"3","body":{"cmd":"update_settings","patch":{"smtp":null}}}').ok).toBe(true);
  expect(parseClientMessage('{"type":"cmd","id":"4","body":{"cmd":"update_settings","patch":{}}}').ok).toBe(true);
});

test('a settings patch is strict at every level and names the unknown field with its path', () => {
  const bad = (patch: unknown) =>
    parseClientMessage(JSON.stringify({ type: 'cmd', id: '9', body: { cmd: 'update_settings', patch } }));
  for (const [patch, where, key] of [
    [{ colour: 'red' }, 'body.patch', 'colour'],
    [{ roastery: { colour: 'red' } }, 'body.patch.roastery', 'colour'],
    [{ machine: { baud: 9600 } }, 'body.patch.machine', 'baud'],
    [{ batch: { dryendC: 1 } }, 'body.patch.batch', 'dryendC'],
    [{ smtp: { passwd: 'x' } }, 'body.patch.smtp', 'passwd'],
  ] as const) {
    const r = bad(patch);
    expect(r).toMatchObject({ ok: false, id: '9' });
    expect(!r.ok && r.message).toContain(where);
    expect(!r.ok && r.message).toContain(key);
  }
  expect(bad({ locale: 'xx' }).ok).toBe(false);
  expect(bad({ smtp: { port: 'x' } }).ok).toBe(false);
});

test('rejects non-JSON', () => {
  expect(parseClientMessage('nope').ok).toBe(false);
});

const cmdLine = (body: unknown) => JSON.stringify({ type: 'cmd', id: '1', body });

test('email command validates the address', () => {
  const email = (to: string) => parseClientMessage(cmdLine({ cmd: 'email', batchId: 'PS-20261208-01', to }));
  expect(email('a@b.co')).toEqual({
    ok: true,
    msg: { type: 'cmd', id: '1', body: { cmd: 'email', batchId: 'PS-20261208-01', to: 'a@b.co' } },
  });
  for (const bad of ['a@b', 'a b@c.d', 'a@b.c,d@e.f', `${'a'.repeat(250)}@b.co`]) expect(email(bad).ok, bad).toBe(false);
  expect(email(`${'a'.repeat(249)}@b.co`).ok).toBe(true); // exactly 254
  expect(parseClientMessage(cmdLine({ cmd: 'email', batchId: '', to: 'a@b.co' })).ok).toBe(false);
});

test('reset_settings parses with no fields and rejects extra ones', () => {
  expect(parseClientMessage(cmdLine({ cmd: 'reset_settings' }))).toEqual({
    ok: true,
    msg: { type: 'cmd', id: '1', body: { cmd: 'reset_settings' } },
  });
  expect(parseClientMessage(cmdLine({ cmd: 'reset_settings', confirm: true })).ok).toBe(false);
});

test('test_email parses', () => {
  expect(parseClientMessage(cmdLine({ cmd: 'test_email', to: 'a@b.co' }))).toEqual({
    ok: true,
    msg: { type: 'cmd', id: '1', body: { cmd: 'test_email', to: 'a@b.co' } },
  });
  expect(parseClientMessage(cmdLine({ cmd: 'test_email', to: 'a@b' })).ok).toBe(false);
});

test('isEmailAddress takes one address of at most 254 characters', () => {
  expect(isEmailAddress('lan@example.com.vn')).toBe(true);
  for (const bad of ['', 'a@b', '@b.co', 'a@.co', 'a@b.c;d@e.f', 'a@b.c d', '<a@b.co>', 'a"b@c.d', `${'a'.repeat(250)}@b.co`]) {
    expect(isEmailAddress(bad), bad).toBe(false);
  }
});

test('PIN_GATED_COMMANDS is exactly the settings and e-mail commands', () => {
  expect([...PIN_GATED_COMMANDS].sort()).toEqual(
    ['email', 'email_day', 'get_settings', 'list_machines', 'reset_settings', 'test_email', 'update_settings'],
  );
});

test('update_batch takes some of lot, species and weightKg, and needs at least one', () => {
  const upd = (extra: object) => parseClientMessage(cmdLine({ cmd: 'update_batch', batchId: 'PS-1', ...extra }));
  expect(upd({ lot: 'Cau Dat' })).toEqual({ ok: true, msg: { type: 'cmd', id: '1', body: { cmd: 'update_batch', batchId: 'PS-1', lot: 'Cau Dat' } } });
  expect(upd({ species: 'arabica', weightKg: 12.5 }).ok).toBe(true);
  expect(upd({ species: null }).ok).toBe(true); // null clears the species
  expect(upd({}).ok).toBe(false); // nothing to change
  expect(upd({ lot: '' }).ok).toBe(false);
  expect(upd({ lot: 'x'.repeat(81) }).ok).toBe(false);
  for (const weightKg of [0, 0.09, 100.1, 500, '12']) expect(upd({ weightKg }).ok, String(weightKg)).toBe(false);
  for (const species of ['excelsa', '', 3]) expect(upd({ species }).ok, String(species)).toBe(false);
  expect(parseClientMessage(cmdLine({ cmd: 'update_batch', lot: 'A' })).ok).toBe(false); // no batch
});

test('update_batch is not PIN-gated: the history keeps who edited', () => {
  expect(PIN_GATED_COMMANDS.has('update_batch')).toBe(false);
});

test('a lot is trimmed by the server, and a blank one is refused (start_batch and update_batch)', () => {
  const bodies = [(lot: string) => ({ cmd: 'start_batch', lot, weightKg: 15 }), (lot: string) => ({ cmd: 'update_batch', batchId: 'PS-1', lot })];
  for (const body of bodies) {
    const parse = (lot: string) => parseClientMessage(JSON.stringify({ type: 'cmd', id: '1', body: body(lot) }));
    expect(parse('  Cau Dat ')).toEqual({ ok: true, msg: { type: 'cmd', id: '1', body: body('Cau Dat') } });
    expect(parse('   ').ok).toBe(false);
    expect(parse(`  ${'L'.repeat(80)}  `).ok).toBe(true); // the limit is on what is left after trimming
    expect(parse('L'.repeat(81)).ok).toBe(false);
  }
});

test('an email command keeps the language it asks for, and refuses one that does not exist', () => {
  const body = (b: object) => {
    const r = parseClientMessage(JSON.stringify({ type: 'cmd', id: '1', body: b }));
    return r.ok && r.msg.type === 'cmd' ? r.msg.body : null;
  };
  const mail = { cmd: 'email', batchId: 'PS-20261208-01', to: 'a@b.co', locale: 'en' };
  expect(body(mail)).toEqual(mail);
  expect(body({ cmd: 'test_email', to: 'a@b.co', locale: 'vi' })).toEqual({ cmd: 'test_email', to: 'a@b.co', locale: 'vi' });
  expect(body({ ...mail, locale: 'xx' })).toBeNull();
});

test('set_mark takes a mark and a time after Charge, or null to take it away', () => {
  const set = (extra: object) => parseClientMessage(cmdLine({ cmd: 'set_mark', batchId: 'PS-1', event: 'FC', ...extra })).ok;
  expect([set({ t: 480 }), set({ t: null })]).toEqual([true, true]);
  expect([set({}), set({ t: 0 }), set({ t: -3 }), set({ t: '480' }), set({ t: 480, event: 'DROP' }), set({ t: 480, event: 'CHARGE' })]).toEqual([false, false, false, false, false, false]);
  expect(PIN_GATED_COMMANDS.has('set_mark')).toBe(false);
});

test('changeover is confirmed, rejected or given both times', () => {
  const parse = (body: object) => parseClientMessage(cmdLine({ cmd: 'changeover', ...body })).ok;
  expect(parse({ action: 'confirm' })).toBe(true);
  expect(parse({ action: 'reject' })).toBe(true);
  expect(parse({ action: 'adjust', dropT: 1388, chargeT: 1414.1 })).toBe(true);
  for (const bad of [{}, { action: 'adjust', dropT: 1388 }, { action: 'adjust', dropT: -1, chargeT: 5 }, { action: 'undo' }]) expect(parse(bad), JSON.stringify(bad)).toBe(false);
});

test('the plan and the roast day: valid ones pass, a batch without a name or a weight out of range does not', () => {
  const ok = (body: object): boolean => parseClientMessage(JSON.stringify({ type: 'cmd', id: '1', body })).ok;
  const add = { cmd: 'plan', action: 'add', lot: 'Arabica', species: 'arabica', weightKg: 15, count: 1, next: true };
  expect(ok(add)).toBe(true);
  expect(ok({ ...add, species: null })).toBe(true);
  expect(ok({ ...add, lot: ' ' })).toBe(false);
  expect(ok({ ...add, weightKg: 500 })).toBe(false);
  expect(ok({ ...add, count: 0 })).toBe(false);
  expect(ok({ cmd: 'plan', action: 'set', id: 'p1', left: 0 })).toBe(true);
  expect(ok({ cmd: 'plan', action: 'next' })).toBe(false);
  expect(ok({ cmd: 'set_drop', batchId: 'PS-1', t: 1388 })).toBe(true);
  expect(ok({ cmd: 'set_drop', batchId: 'PS-1', t: 0 })).toBe(false);
  expect(ok({ cmd: 'email_day', batchIds: ['PS-1'], to: 'a@b.co' })).toBe(true);
  expect(ok({ cmd: 'email_day', batchIds: [], to: 'a@b.co' })).toBe(false);
  expect(ok({ cmd: 'day', action: 'start' })).toBe(true);
  expect(ok({ cmd: 'day', action: 'pause' })).toBe(false);
});
