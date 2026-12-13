import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';

export function defaultConfigPath(): string {
  return process.env.ROASTD_CONFIG ?? join(homedir(), '.config', 'roastd', 'config.yaml');
}

/** Expands a leading "~" to the home directory. */
export function expandHome(p: string): string {
  return p === '~' || p.startsWith('~/') ? join(homedir(), p.slice(1)) : p;
}

/** The largest logo image roastd accepts, when it is saved and again when it is emailed. */
export const MAX_LOGO_BYTES = 1024 * 1024;

/** Whether `file` lies strictly inside `dir`. Both must already be resolved (real paths, when links matter). */
export function isInside(dir: string, file: string): boolean {
  const rel = relative(dir, file);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

export const isPipePath = (p: string) => p.startsWith('\\\\.\\pipe\\') || p.startsWith('\\\\?\\pipe\\');
