import { z } from 'zod';
import type { ControllerType } from './controllers.js';
import type { RoasterDriver } from './driver.js';
import { ModbusRtuDriver } from './modbus/driver.js';
import { parseModbusProfile } from './modbus/profile.js';
import { channelShape, checkChannelNames, type DriverKind, type MachineProfile, profileShape } from './profile.js';
import { parseSimulatorProfile, SimulatorDriver } from './simulator.js';
import { check } from './yaml-files.js';

/** Every driver there is. A new one is added here, with its own reading of a profile. */
const KINDS: Record<string, DriverKind> = {
  simulator: { needsPort: false, parse: parseSimulatorProfile, create: (deps) => new SimulatorDriver(deps.now) },
  // not deps.now: the Modbus driver's deadline needs a clock that never steps
  'modbus-rtu': { needsPort: true, parse: parseModbusProfile, create: () => new ModbusRtuDriver() },
};

const kindOf = (kind: string): DriverKind | undefined => (Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined);

/** A profile that names no driver there is still loads, so that roastd can say which driver is missing. */
const anyProfile = z.object({ ...profileShape, channels: z.array(z.object(channelShape)) }).superRefine(checkChannelNames);

export function parseProfile(data: unknown, controllers: ControllerType[]): MachineProfile {
  const named = typeof data === 'object' && data !== null ? (data as { driver?: unknown }).driver : undefined;
  const kind = typeof named === 'string' ? kindOf(named) : undefined;
  return kind ? kind.parse(data, controllers) : check(anyProfile, data);
}

export const needsPort = (kind: string): boolean => kindOf(kind)?.needsPort ?? false;

export function createDriver(kind: string, deps: { now?: () => number } = {}): RoasterDriver {
  const found = kindOf(kind);
  if (!found) throw new Error(`unknown driver kind: ${kind}`);
  return found.create(deps);
}
