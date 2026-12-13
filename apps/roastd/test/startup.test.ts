import { expect, test } from 'vitest';
import { loadMachines, type MachineProfile } from '@roast/drivers';
import { resolveMachine } from '../src/startup.js';

/** The built-in machines, with a warning from loading that must survive. */
const loaded = () => ({ profiles: loadMachines().profiles, warnings: ['skipped a bad file'] });
const cannotLoad = (id: string) => `machine profile "${id}" cannot be loaded; roastd is not reading the roaster`;
const standIn = (id: string): MachineProfile => ({ id, name: id, manufacturer: '', driver: 'missing', channels: [] });

test('a known profile gets its driver', () => {
  const r = resolveMachine('simulator', loaded());
  expect(r.profile.id).toBe('simulator');
  expect(r.driver.kind).toBe('simulator');
  expect(r.warnings).toEqual(['skipped a bad file']);
});

test('a roaster left on the simulator port is read as chosen, with a warning', () => {
  const r = resolveMachine('bacco-bc30m1', loaded(), 'sim');
  expect(r.driver.kind).toBe('modbus-rtu');
  expect(r.warnings.at(-1)).toBe('machine.port is "sim", the simulator\'s: choose the port bacco-bc30m1 is plugged into');
  expect(resolveMachine('bacco-bc30m1', loaded(), '/dev/ttyUSB0').warnings).toEqual(['skipped a bad file']);
  expect(resolveMachine('simulator', loaded(), 'sim').warnings).toEqual(['skipped a bad file']);
});

test('a missing profile starts with a stand-in and says why', async () => {
  const input = loaded();
  const r = resolveMachine('my-roaster', input);
  expect(r.profile).toEqual(standIn('my-roaster'));
  expect(r.driver.kind).toBe('missing');
  await expect(r.driver.open(r.profile, '/dev/ttyUSB0')).rejects.toThrow(/my-roaster/);
  await expect(r.driver.read()).rejects.toThrow(/my-roaster/);
  await expect(r.driver.close()).resolves.toBeUndefined();
  expect(r.warnings).toEqual(['skipped a bad file', cannotLoad('my-roaster')]);
  expect(input.warnings).toEqual(['skipped a bad file']); // the loader's list is left as it was
});

test('a profile with a driver roastd does not have is treated as missing', () => {
  const odd: MachineProfile = { id: 'odd', name: 'Odd', manufacturer: 'Me', driver: 'telepathy', channels: [] };
  const r = resolveMachine('odd', { profiles: [odd], warnings: [] });
  expect(r.profile).toEqual(standIn('odd'));
  expect(r.driver.kind).toBe('missing');
  expect(r.warnings).toEqual([cannotLoad('odd')]);
});
