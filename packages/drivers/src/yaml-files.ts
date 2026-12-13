import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { z } from 'zod';

/** The *.yaml / *.yml files in `dir`, sorted (missing dir → []). */
export function yamlFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/i.test(f))
    .sort();
}

/** Reads one file and converts it. Throws one line naming the file, whatever is wrong with it. */
export function readYaml<T>(dir: string, file: string, kind: string, convert: (data: unknown) => T): T {
  const path = join(dir, file);
  try {
    return convert(parse(readFileSync(path, 'utf8')));
  } catch (err) {
    // A YAML syntax error goes on to quote the source over several lines; the first one says what and where.
    const reason = (err as Error).message.split('\n')[0]!.replace(/:$/, '');
    throw new Error(`invalid ${kind} ${path}: ${reason}`);
  }
}

/** `data` as the schema's output; throws listing every issue with its field. */
export function check<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return parsed.data;
}
