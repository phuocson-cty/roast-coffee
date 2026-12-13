import { z } from 'zod';
import type { ControllerType } from './controllers.js';
import type { RoasterDriver } from './driver.js';

/** One temperature a roaster gives, as far as everything but its driver needs to know it. */
export interface Channel {
  name: string;
  label?: string;
  chart: boolean;
  /** A reading outside it is nonsense and is dropped. */
  range: [number, number];
}

/** A roaster model: who made it, which driver reads it and which temperatures it gives. A driver adds its own fields. */
export interface MachineProfile {
  id: string;
  name: string;
  manufacturer: string;
  driver: string;
  channels: Channel[];
}

/** What a driver kind brings: its own reading of a profile file, and the driver. */
export interface DriverKind {
  /** The driver reaches the machine over a port, which the user has to name. */
  needsPort: boolean;
  /** Validates a profile file's data, the driver's own fields included; throws listing every issue. */
  parse: (data: unknown, controllers: ControllerType[]) => MachineProfile;
  create: (deps: { now?: () => number }) => RoasterDriver;
}

export const channelShape = {
  name: z
    .string()
    .regex(/^[\p{L}\p{N} _-]{1,12}$/u)
    .refine((s) => s === s.trim(), 'must not start or end with a space'),
  label: z.string().min(1).optional(),
  chart: z.boolean().default(true),
  range: z
    .tuple([z.number(), z.number()])
    .refine(([min, max]) => min < max, 'min must be below max')
    .default([-20, 1200]),
};

export const profileShape = {
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  manufacturer: z.string().min(1),
  driver: z.string().min(1),
};

/** Channel names are unique whatever the case, and bean and air temperature are written BT and ET. */
export function checkChannelNames(profile: { channels: Array<{ name: string }> }, ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  profile.channels.forEach(({ name }, i) => {
    const lower = name.toLowerCase();
    const fail = (message: string) => ctx.addIssue({ code: 'custom', path: ['channels', i, 'name'], message });
    if (seen.has(lower)) fail(`duplicate channel name "${name}"`);
    if ((lower === 'bt' || lower === 'et') && name !== lower.toUpperCase()) fail(`"${name}" must be written ${lower.toUpperCase()}`);
    seen.add(lower);
  });
}
