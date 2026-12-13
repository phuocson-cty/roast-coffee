import { expect, test, vi } from 'vitest';

// The serialport package loads a native binary when it is first imported. Here that load fails, as it would with a
// binary built for another machine. A separate file: the mock applies to every import in it.
const serialport = vi.hoisted(() => ({ loads: 0 }));
vi.mock('serialport', () => {
  serialport.loads++;
  throw new Error('serialport binary does not load');
});

const SERIAL = { baudRate: 9600, parity: 'none', dataBits: 8, stopBits: 1 } as const;

test('a serialport binary that does not load fails only the port open', async () => {
  const { BUILTIN_MACHINES_DIR, createDriver, loadProfiles, openSerialLink } = await import('@roast/drivers');
  expect(serialport.loads).toBe(0);

  const simulator = createDriver('simulator');
  await simulator.open(loadProfiles(BUILTIN_MACHINES_DIR).find((p) => p.id === 'simulator')!, 'sim');
  expect((await simulator.read()).bt).toEqual(expect.any(Number));
  expect(serialport.loads).toBe(0);

  // Vitest wraps what a mock factory throws: the load failure is the cause.
  await expect(openSerialLink('/dev/mock', SERIAL)).rejects.toMatchObject({
    cause: { message: 'serialport binary does not load' },
  });
  expect(serialport.loads).toBe(1);
});
