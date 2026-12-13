import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import type { PortInfo } from '@roast/protocol';

/** The file-system calls port discovery makes, injectable for tests. */
export interface PortFs {
  platform: string;
  readdir(p: string): string[];
  exists(p: string): boolean;
  readFile(p: string): string;
  realpath(p: string): string;
}

const realFs: PortFs = {
  platform: process.platform,
  readdir: (p) => readdirSync(p),
  exists: (p) => existsSync(p),
  readFile: (p) => readFileSync(p, 'utf8'),
  realpath: (p) => realpathSync(p),
};

const TTY_PATTERN = /^tty(USB|ACM)\d+$/;

/** Runs `f`; any throw (missing directory, unreadable file, dangling link) counts as absent. */
function attempt<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch {
    return undefined;
  }
}

/**
 * The USB vendor/product ids behind a tty. cdc-acm (`ttyACM*`): `device/..` is the USB device. usb-serial
 * (`ttyUSB*`: FTDI, CH340, CP210x, PL2303): `device/..` is the interface directory, so the USB device is
 * `device/../..`. Both ids must come from the same directory (the first with both files); a lone id is never reported.
 * Paths are strings, not path.join: `device` is a symlink, so the `..` must reach the kernel unfolded.
 */
function usbIds(fs: PortFs, ttyName: string): { vid: string; pid: string } | undefined {
  const device = `/sys/class/tty/${ttyName}/device`;
  for (const dir of [`${device}/..`, `${device}/../..`]) {
    const vid = attempt(() => fs.readFile(`${dir}/idVendor`).trim());
    const pid = attempt(() => fs.readFile(`${dir}/idProduct`).trim());
    if (vid && pid) return { vid, pid };
  }
  return undefined;
}

/**
 * Serial ports a roaster might be on (Linux only): the udev alias `/dev/roaster`, the stable
 * `/dev/serial/by-id` links, then any other `/dev/ttyUSB*` / `/dev/ttyACM*`. A device is listed once, under the
 * first of these names, so the stored port survives a reboot that renumbers the ttys. Never throws.
 */
export function listPorts(fs: PortFs = realFs): PortInfo[] {
  if (fs.platform !== 'linux') return [];
  const ports: PortInfo[] = [];
  const seen = new Set<string>();

  const add = (path: string, resolved: string, label: string): void => {
    if (seen.has(resolved)) return;
    seen.add(resolved);
    const ttyName = resolved.slice(resolved.lastIndexOf('/') + 1);
    const ids = usbIds(fs, ttyName);
    ports.push({ path, ...ids, label });
  };
  const resolve = (p: string): string => attempt(() => fs.realpath(p)) ?? p;

  if (attempt(() => fs.exists('/dev/roaster'))) add('/dev/roaster', resolve('/dev/roaster'), 'roaster (udev)');

  const byIdDir = '/dev/serial/by-id';
  for (const name of [...(attempt(() => fs.readdir(byIdDir)) ?? [])].sort()) {
    const link = `${byIdDir}/${name}`;
    add(link, resolve(link), name);
  }

  for (const name of [...(attempt(() => fs.readdir('/dev')) ?? [])].filter((n) => TTY_PATTERN.test(n)).sort()) {
    add(`/dev/${name}`, resolve(`/dev/${name}`), name);
  }
  return ports;
}
