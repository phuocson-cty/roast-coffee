import { mkdir, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { BatchData } from '@roast/protocol';
import { chartSvg } from './chart.js';
import { artisanCsv } from './csv.js';
import { batchJson } from './json.js';
import { renderPng } from './png.js';

// The one import path for every exporter: roastd writes the files, roast-web serves them, the report mail draws from them.
export { batchJson };
export { chartSvg, runs } from './chart.js';
export { artisanCsv } from './csv.js';
export { escapeHtml } from './escape.js';
export { renderPng } from './png.js';

export interface BatchFiles {
  csv: string;
  json: string;
  png: string;
}

/** `<id> · <lot> · DD/MM/YYYY`, the date in `timeZone`. */
export function batchTitle(b: BatchData, timeZone: string): string {
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(b.meta.chargeAt));
  return `${b.meta.id} · ${b.meta.lot} · ${date}`;
}

/** The Artisan-importable CSV of a batch. */
export function batchCsv(b: BatchData, timeZone: string): string {
  return artisanCsv(b, timeZone);
}

/** The 1600 by 900 chart of a batch as a PNG. The title is `batchTitle` unless the caller gives one. */
export function batchPng(b: BatchData, timeZone: string, title: string = batchTitle(b, timeZone)): Buffer {
  return renderPng(chartSvg(b, { width: 1600, height: 900, title }));
}

/** Writes `<dir>/<name>` through `<dir>/.<name>.tmp` and a rename; the tmp file is removed when anything fails. */
async function writeAtomic(dir: string, name: string, data: string | Buffer): Promise<string> {
  const tmp = join(dir, `.${name}.tmp`);
  const dest = join(dir, name);
  try {
    const fh = await open(tmp, 'w');
    try {
      await fh.writeFile(data);
      await fh.sync(); // the rename must not outlive the data in a power cut
    } finally {
      await fh.close();
    }
    await rename(tmp, dest);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  return dest;
}

/**
 * Writes `<id>.csv`, `<id>.json` and `<id>.png` into `dir` (created when missing), each atomically, and returns the paths.
 * Everything is rendered before the first file is written. Rejects on the first failure.
 */
export async function writeBatchFiles(
  dir: string,
  b: BatchData,
  o: { timeZone: string; title: string },
): Promise<BatchFiles> {
  await mkdir(dir, { recursive: true }); // first await: the rendering below never runs in the caller's tick
  const csv = batchCsv(b, o.timeZone);
  const json = batchJson(b);
  const png = batchPng(b, o.timeZone, o.title);
  return {
    csv: await writeAtomic(dir, `${b.meta.id}.csv`, csv),
    json: await writeAtomic(dir, `${b.meta.id}.json`, json),
    png: await writeAtomic(dir, `${b.meta.id}.png`, png),
  };
}

/** Writes one file of a batch (`<id>.png`, `<id>.csv`) into `dir`, created when missing, atomically. */
export async function writeBatchFile(dir: string, name: string, data: string | Buffer): Promise<string> {
  await mkdir(dir, { recursive: true });
  return writeAtomic(dir, name, data);
}

/** Rewrites only `<id>.json` (a later change such as the roasted weight), atomically. */
export async function writeBatchJson(dir: string, b: BatchData): Promise<string> {
  await mkdir(dir, { recursive: true });
  return writeAtomic(dir, `${b.meta.id}.json`, batchJson(b));
}
