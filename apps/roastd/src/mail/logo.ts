import { closeSync, fstatSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { expandHome, isInside, MAX_LOGO_BYTES } from '../paths.js';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

const startsWith = (buf: Buffer, magic: number[]): boolean => buf.length >= magic.length && magic.every((b, i) => buf[i] === b);

/**
 * Reads the roastery logo for an email. The settings check ran when the path was saved, but the file can change after
 * that, so it is judged again: its real path (symlinks resolved) must lie inside `logoDir`, it must be at most 1 MB, and
 * its first bytes must be a PNG or JPEG signature. Returns null, never throws, when any of that fails.
 */
export function loadLogo(
  path: string | undefined,
  logoDir: string,
): { content: Buffer; contentType: 'image/png' | 'image/jpeg' } | null {
  if (!path) return null;
  let fd: number | undefined;
  try {
    const real = realpathSync(resolve(expandHome(path)));
    if (!isInside(realpathSync(resolve(expandHome(logoDir))), real)) return null;
    if (!statSync(real).isFile()) return null; // before open: opening a FIFO would block the daemon
    fd = openSync(real, 'r');
    const st = fstatSync(fd); // the opened file, so a swap after the checks above cannot change what is read
    if (!st.isFile() || st.size > MAX_LOGO_BYTES) return null;
    const content = Buffer.alloc(st.size);
    let read = 0;
    while (read < st.size) {
      const n = readSync(fd, content, read, st.size - read, read);
      if (n === 0) break;
      read += n;
    }
    if (read !== st.size) return null;
    if (startsWith(content, PNG_MAGIC)) return { content, contentType: 'image/png' };
    if (startsWith(content, JPEG_MAGIC)) return { content, contentType: 'image/jpeg' };
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
