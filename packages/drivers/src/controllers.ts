import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { check, readYaml, yamlFiles } from './yaml-files.js';

export type DataType = 'int16' | 'uint16' | 'int32' | 'uint32' | 'float32';

export interface RegisterRef {
  register: number;
  type: DataType;
  wordOrder: 'high-first' | 'low-first';
}

/** A temperature controller model: which registers hold what, whatever roaster it is fitted to. */
export interface ControllerType {
  id: string;
  name: string;
  /** Read-only function codes: 3 (holding registers) or 4 (input registers). */
  functionCode: 3 | 4;
  value: RegisterRef;
  target?: RegisterRef;
  decimals?: RegisterRef;
  /** Used when there is no decimals register. */
  scale: number;
  status?: { register: number; faultMask: number };
  /** Raw numbers, before scaling, that mean there is no reading. */
  invalidValues: number[];
}

export const functionCodeSchema = z.union([z.literal(3), z.literal(4)]);
const register = z.number().int().min(0).max(65535);

export const registerRefSchema = z.strictObject({
  register,
  type: z.enum(['int16', 'uint16', 'int32', 'uint32', 'float32']).default('int16'),
  wordOrder: z.enum(['high-first', 'low-first']).default('high-first'),
});

/** The fields a controller type shares with a channel that names its registers itself. */
export const decodingShape = {
  scale: z
    .number()
    .refine((v) => v !== 0, 'must not be 0') // every reading would be 0, and look real
    .default(1),
  status: z.strictObject({ register, faultMask: z.number().int().min(0).max(0xffff) }).optional(),
  invalidValues: z.array(z.number()).default([]),
};

// Strict: a misspelt optional field would otherwise be dropped, and the readings be wrong with no error.
const controllerTypeSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  functionCode: functionCodeSchema.default(3),
  value: registerRefSchema,
  target: registerRefSchema.optional(),
  decimals: registerRefSchema.optional(),
  ...decodingShape,
});

/** Absolute path of the controller types shipped with this package. */
export const BUILTIN_CONTROLLERS_DIR = fileURLToPath(new URL('../controllers', import.meta.url));

export function readControllerFile(dir: string, file: string): ControllerType {
  return readYaml(dir, file, 'controller type', (data) => check(controllerTypeSchema, data));
}

/** Loads every *.yaml / *.yml controller type in `dir` (missing dir → []). Throws naming the offending file. */
export function loadControllers(dir: string): ControllerType[] {
  return yamlFiles(dir).map((file) => readControllerFile(dir, file));
}
