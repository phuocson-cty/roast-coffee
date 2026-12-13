import { z } from 'zod';
import { type ControllerType, decodingShape, functionCodeSchema, registerRefSchema } from '../controllers.js';
import { type Channel, channelShape, checkChannelNames, type MachineProfile, profileShape } from '../profile.js';
import { check } from '../yaml-files.js';

/** One temperature to read over Modbus, complete: the controller type is already resolved into it. */
export interface ModbusChannel extends Channel, Omit<ControllerType, 'id' | 'name'> {
  slave: number;
}

export interface ModbusProfile extends MachineProfile {
  usb?: { vid: string; pid: string };
  serial: { baudRate: number; parity: 'none' | 'even' | 'odd'; dataBits: 7 | 8; stopBits: 1 | 2 };
  channels: ModbusChannel[];
}

const modbusShape = { ...channelShape, slave: z.number().int().min(1).max(247) };
const typedChannel = z.strictObject({ ...modbusShape, controller: z.string().min(1) });
const inlineChannel = z.strictObject({ ...modbusShape, ...registerRefSchema.shape, functionCode: functionCodeSchema, ...decodingShape });

// A channel naming a controller type takes no register fields, and one without takes them itself. Choosing by
// `controller` (not a z.union) makes a mix of the two report the field that does not belong.
const channelSchema = z.unknown().transform((raw, ctx) => {
  const schema = typeof raw === 'object' && raw !== null && 'controller' in raw ? typedChannel : inlineChannel;
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  for (const { path, message } of parsed.error.issues) ctx.addIssue({ code: 'custom', path, message });
  return z.NEVER;
});

const schema = z
  .object({
    ...profileShape,
    usb: z.object({ vid: z.string().regex(/^[0-9a-f]{4}$/i), pid: z.string().regex(/^[0-9a-f]{4}$/i) }).optional(),
    serial: z
      .object({
        baudRate: z.number().int().positive(),
        parity: z.enum(['none', 'even', 'odd']),
        dataBits: z.union([z.literal(7), z.literal(8)]),
        stopBits: z.union([z.literal(1), z.literal(2)]),
      })
      .optional(),
    channels: z.array(channelSchema),
  })
  .superRefine((profile, ctx) => {
    checkChannelNames(profile, ctx);
    if (!profile.serial) ctx.addIssue({ code: 'custom', path: ['serial'], message: 'a modbus-rtu profile needs serial settings' });
    if (!profile.channels.some((c) => c.name === 'BT')) {
      ctx.addIssue({ code: 'custom', path: ['channels'], message: 'a modbus-rtu profile needs a BT channel' });
    }
  });

function resolveChannel(channel: z.output<typeof channelSchema>, i: number, controllers: ControllerType[]): ModbusChannel {
  if ('controller' in channel) {
    const { controller, ...own } = channel;
    const found = controllers.find((c) => c.id === controller);
    if (!found) throw new Error(`channels.${i}.controller: unknown controller "${controller}"`);
    const { id: _id, name: _typeName, ...registers } = found;
    return { ...registers, ...own };
  }
  const { register, type, wordOrder, ...own } = channel;
  return { ...own, value: { register, type, wordOrder } };
}

export function parseModbusProfile(data: unknown, controllers: ControllerType[]): ModbusProfile {
  const profile = check(schema, data);
  return { ...profile, serial: profile.serial!, channels: profile.channels.map((c, i) => resolveChannel(c, i, controllers)) };
}
