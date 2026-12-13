import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { BUILTIN_CONTROLLERS_DIR, BUILTIN_MACHINES_DIR, loadControllers, loadMachines, loadProfiles, needsPort, type ModbusChannel } from '@roast/drivers';

/** A fresh folder holding the given files. */
function folder(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'profiles-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

const SERIAL = 'serial: { baudRate: 9600, parity: none, dataBits: 8, stopBits: 1 }';
const BT = '{ name: BT, controller: hanyoung-nux-vx, slave: 1 }';

/** A valid modbus-rtu profile; each rejection case changes one thing in it. */
function profile({ id = 'demo', serial = SERIAL, channels = [BT] }: { id?: string; serial?: string; channels?: string[] } = {}): string {
  return [`id: ${id}`, 'name: Demo', 'manufacturer: Acme', 'driver: modbus-rtu', serial, 'channels:', ...channels.map((c) => `  - ${c}`)].join('\n');
}

const CONTROLLER = 'id: acme-pid\nname: Acme PID\nfunctionCode: 4\nvalue: { register: 100, type: float32, wordOrder: low-first }\n';

test('built-in profiles include the simulator', () => {
  const sim = loadProfiles(BUILTIN_MACHINES_DIR).find((p) => p.id === 'simulator');
  expect(sim).toMatchObject({ name: 'Simulator (demo)', driver: 'simulator', channels: [], simulator: { seed: 42 } });
});

test('the built-in controller types load', () => {
  const vx = loadControllers(BUILTIN_CONTROLLERS_DIR).find((c) => c.id === 'hanyoung-nux-vx');
  expect(vx).toEqual({
    id: 'hanyoung-nux-vx',
    name: 'Hanyoung Nux VX series',
    functionCode: 3,
    value: { register: 0, type: 'int16', wordOrder: 'high-first' },
    target: { register: 1, type: 'int16', wordOrder: 'high-first' },
    decimals: { register: 3, type: 'int16', wordOrder: 'high-first' },
    scale: 1,
    status: { register: 11, faultMask: 0xfce0 },
    invalidValues: [],
  });
});

test('the BC30M1 profile resolves its controller type', () => {
  const p = loadProfiles(BUILTIN_MACHINES_DIR).find((x) => x.id === 'bacco-bc30m1')!;
  expect(p).toMatchObject({
    driver: 'modbus-rtu',
    usb: { vid: '1a86', pid: '7523' },
    serial: { baudRate: 9600, parity: 'none', dataBits: 8, stopBits: 1 },
  });
  expect((p.channels as ModbusChannel[]).map((c) => [c.name, c.slave, c.chart])).toEqual([['BT', 3, true], ['ET', 4, true], ['CT', 5, false]]);
  expect(p.channels[0]).toMatchObject({
    functionCode: 3,
    value: { register: 0, type: 'int16' },
    decimals: { register: 3 },
    status: { register: 11, faultMask: 0xfce0 },
    range: [-20, 1200],
  });
});

test('an inline channel validates and defaults', () => {
  const dir = folder({ 'demo.yaml': profile({ channels: ['{ name: BT, slave: 2, functionCode: 4, register: 40, scale: 0.1 }'] }) });
  expect(loadProfiles(dir)[0]!.channels).toEqual([
    {
      name: 'BT',
      slave: 2,
      functionCode: 4,
      value: { register: 40, type: 'int16', wordOrder: 'high-first' },
      scale: 0.1,
      invalidValues: [],
      chart: true,
      range: [-20, 1200],
    },
  ]);
});

test('an inline channel keeps every optional field', () => {
  const channel =
    '{ name: BT, label: "Bean temp", slave: 2, functionCode: 3, register: 40, type: float32, wordOrder: low-first, ' +
    'status: { register: 11, faultMask: 3 }, invalidValues: [32767], chart: false, range: [0, 300] }';
  const dir = folder({ 'demo.yaml': profile({ channels: [channel] }) });
  expect(loadProfiles(dir)[0]!.channels[0]).toEqual({
    name: 'BT',
    label: 'Bean temp',
    slave: 2,
    functionCode: 3,
    value: { register: 40, type: 'float32', wordOrder: 'low-first' },
    scale: 1,
    status: { register: 11, faultMask: 3 },
    invalidValues: [32767],
    chart: false,
    range: [0, 300],
  });
});

test('channel names may be Vietnamese words with spaces', () => {
  const dir = folder({ 'demo.yaml': profile({ channels: [BT, '{ name: Khói 2, controller: hanyoung-nux-vx, slave: 2 }'] }) });
  expect(loadProfiles(dir)[0]!.channels.map((c) => c.name)).toEqual(['BT', 'Khói 2']);
});

test('the base fixture of the rejection tests is valid', () => {
  expect(loadProfiles(folder({ 'demo.yaml': profile() }))).toHaveLength(1);
});

const inline = (extra: string) => `{ name: BT, slave: 1, functionCode: 3, register: 0${extra} }`;
const named = (name: string) => `{ name: "${name}", controller: hanyoung-nux-vx, slave: 2 }`;

test.each<[string, string, RegExp]>([
  ['function code 6', profile({ channels: ['{ name: BT, slave: 1, functionCode: 6, register: 0 }'] }), /functionCode/],
  ['an inline channel without a function code', profile({ channels: ['{ name: BT, slave: 1, register: 0 }'] }), /functionCode/],
  ['controller mixed with register', profile({ channels: ['{ name: BT, controller: hanyoung-nux-vx, slave: 1, register: 0 }'] }), /register/],
  ['controller mixed with scale', profile({ channels: ['{ name: BT, controller: hanyoung-nux-vx, slave: 1, scale: 0.1 }'] }), /scale/],
  ['a misspelt field', profile({ channels: [inline(', wordorder: low-first')] }), /wordorder/],
  ['an unknown controller', profile({ channels: ['{ name: BT, controller: nope, slave: 1 }'] }), /unknown controller "nope"/],
  ['no BT', profile({ channels: [named('ET')] }), /needs a BT channel/],
  ['"et"', profile({ channels: [BT, named('et')] }), /must be written ET/],
  ['"bt"', profile({ channels: [named('bt')] }), /must be written BT/],
  ['a name starting with a space', profile({ channels: [BT, named(' CT')] }), /channels\.1\.name: .*space/],
  ['a name ending with a space', profile({ channels: [BT, named('CT ')] }), /channels\.1\.name: .*space/],
  ['a name of only spaces', profile({ channels: [BT, named('   ')] }), /channels\.1\.name: .*space/],
  ['an empty range', profile({ channels: [inline(', range: [100, 100]')] }), /channels\.0\.range: min must be below max/],
  ['a reversed range', profile({ channels: [inline(', range: [300, 0]')] }), /channels\.0\.range: min must be below max/],
  ['scale 0', profile({ channels: [inline(', scale: 0')] }), /channels\.0\.scale: must not be 0/],
  ['duplicate names', profile({ channels: [BT, named('CT'), named('ct')] }), /duplicate channel name/],
  ['a name over 12 characters', profile({ channels: [BT, named('Thirteen char')] }), /channels\.1\.name/],
  ['slave 0', profile({ channels: ['{ name: BT, controller: hanyoung-nux-vx, slave: 0 }'] }), /slave/],
  ['slave 248', profile({ channels: ['{ name: BT, controller: hanyoung-nux-vx, slave: 248 }'] }), /slave/],
  ['no serial', profile({ serial: '' }), /needs serial/],
])('loadProfiles rejects %s, naming the file', (_case, text, reason) => {
  const dir = folder({ 'bad.yaml': text });
  expect(() => loadProfiles(dir)).toThrow(/bad\.yaml/);
  expect(() => loadProfiles(dir)).toThrow(reason);
});

test('loadProfiles rejects a file that is not YAML, naming it', () => {
  expect(() => loadProfiles(folder({ 'broken.yaml': 'id: [' }))).toThrow(/broken\.yaml/);
});

test('loadControllers reads a user type and defaults a 32-bit value', () => {
  expect(loadControllers(folder({ 'acme.yaml': CONTROLLER }))).toEqual([
    { id: 'acme-pid', name: 'Acme PID', functionCode: 4, value: { register: 100, type: 'float32', wordOrder: 'low-first' }, scale: 1, invalidValues: [] },
  ]);
});

test.each<[string, string]>([
  ['function code 6', CONTROLLER.replace('functionCode: 4', 'functionCode: 6')],
  ['a misspelt field', `${CONTROLLER}taget: { register: 1 }\n`],
  ['invalid YAML', 'id: ['],
  ['scale 0', `${CONTROLLER}scale: 0\n`],
])('loadControllers rejects %s, naming the file', (_case, text) => {
  expect(() => loadControllers(folder({ 'bad.yaml': text }))).toThrow(/bad\.yaml/);
});

test('loadMachines without user folders gives the built-ins and no warnings', () => {
  const { profiles, warnings } = loadMachines();
  expect(profiles.map((p) => p.id)).toEqual(['bacco-bc30m1', 'simulator']);
  expect(warnings).toEqual([]);
});

test('loadMachines skips a bad user file and a copy of a built-in id, with a warning naming each', () => {
  const machines = folder({
    'broken.yaml': 'id: [',
    'copy.yaml': profile({ id: 'bacco-bc30m1' }),
    'good.yaml': profile({ id: 'my-roaster' }),
  });
  const { profiles, warnings } = loadMachines({ machines, controllers: folder() });
  expect(profiles.map((p) => p.id)).toEqual(['bacco-bc30m1', 'simulator', 'my-roaster']);
  expect(profiles[0]!.name).toBe('Bacco BC30M1');
  expect(warnings).toHaveLength(2);
  expect(warnings[0]).toMatch(/broken\.yaml/);
  expect(warnings[1]).toMatch(/copy\.yaml.*already/);
  expect(warnings.join('')).not.toContain('\n');
});

test('loadMachines keeps the first of two user profiles with the same id', () => {
  const machines = folder({ 'a.yaml': profile({ id: 'mine' }), 'b.yaml': profile({ id: 'mine' }) });
  const { profiles, warnings } = loadMachines({ machines, controllers: folder() });
  expect(profiles.filter((p) => p.id === 'mine')).toHaveLength(1);
  expect(warnings).toEqual([expect.stringMatching(/b\.yaml.*already/)]);
});

test('loadMachines resolves a user controller type, and tolerates missing user folders', () => {
  const controllers = folder({ 'acme.yaml': CONTROLLER });
  const machines = folder({ 'mine.yaml': profile({ id: 'mine', channels: ['{ name: BT, controller: acme-pid, slave: 7 }'] }) });
  const loaded = loadMachines({ machines, controllers });
  expect(loaded.warnings).toEqual([]);
  expect(loaded.profiles.find((p) => p.id === 'mine')!.channels[0]).toMatchObject({ slave: 7, functionCode: 4, value: { register: 100, type: 'float32' } });

  const gone = join(folder(), 'not-there');
  expect(loadMachines({ machines: gone, controllers: gone })).toEqual(loadMachines());
});

test('loadMachines warns about a bad user controller type and the profile that needs it, and loads the rest', () => {
  const controllers = folder({
    'acme.yaml': CONTROLLER.replace('functionCode: 4', 'functionCode: 6'),
    'taken.yaml': CONTROLLER.replace('acme-pid', 'hanyoung-nux-vx'),
  });
  const machines = folder({
    'needs-acme.yaml': profile({ id: 'needs-acme', channels: ['{ name: BT, controller: acme-pid, slave: 1 }'] }),
    'plain.yaml': profile({ id: 'plain' }),
  });
  const { profiles, warnings } = loadMachines({ machines, controllers });
  expect(profiles.map((p) => p.id)).toEqual(['bacco-bc30m1', 'simulator', 'plain']);
  // The built-in type wins over the user file that reuses its id.
  expect((profiles[2]!.channels[0] as ModbusChannel).functionCode).toBe(3);
  expect(warnings).toEqual([
    expect.stringMatching(/acme\.yaml/),
    expect.stringMatching(/taken\.yaml.*already/),
    expect.stringMatching(/needs-acme\.yaml.*unknown controller "acme-pid"/),
  ]);
});

test('loadMachines survives a user folder it cannot read', () => {
  const notADir = join(folder({ machines: 'a file, not a folder' }), 'machines');
  const { profiles, warnings } = loadMachines({ machines: notADir, controllers: notADir });
  expect(profiles.map((p) => p.id)).toEqual(['bacco-bc30m1', 'simulator']);
  expect(warnings).toHaveLength(2);

  const machines = folder();
  mkdirSync(join(machines, 'folder.yaml'));
  expect(loadMachines({ machines, controllers: folder() }).warnings).toEqual([expect.stringMatching(/folder\.yaml/)]);
});

test('a driver without registers declares its channels without Modbus fields, under the same naming rules', () => {
  const demo = (channels: string) => ['id: demo2', 'name: Demo', 'manufacturer: Acme', 'driver: simulator', 'channels:', channels].join('\n');
  const [loaded] = loadProfiles(folder({ 'demo.yaml': demo('  - { name: CT, label: Chamber, chart: false }') }));
  expect(loaded!.channels).toEqual([{ name: 'CT', label: 'Chamber', chart: false, range: [-20, 1200] }]);
  expect(() => loadProfiles(folder({ 'demo.yaml': demo('  - { name: bt }') }))).toThrow(/must be written BT/);
});

test('only a driver that reaches a machine needs a port', () => {
  expect([needsPort('modbus-rtu'), needsPort('simulator'), needsPort('telepathy')]).toEqual([true, false, false]);
});
