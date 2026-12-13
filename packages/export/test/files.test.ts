import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { BatchData } from '@roast/protocol';
import { batchTitle, writeBatchFiles, writeBatchJson } from '@roast/export';
import { tempDir } from '../../../apps/roastd/test/helpers.js';

const TZ = 'Asia/Ho_Chi_Minh';

const batch = (roastedKg: number | null = null): BatchData => ({
  meta: {
    id: 'PS-20261208-01', lot: 'Cau Dat', weightKg: 15, roastedKg, operator: 'Lan', profileId: 'simulator',
    // 2026-12-08 07:30 in Asia/Ho_Chi_Minh
    chargeAt: Date.UTC(2026, 11, 8, 0, 30), endedAt: null, status: 'dropped',
  },
  samples: Array.from({ length: 30 }, (_, i) => ({ t: i, bt: 100 + i, et: 150 + i / 2, ror: i === 0 ? null : 6 })),
  events: [
    { type: 'CHARGE', t: 0, bt: 100, et: 150, source: 'auto' },
    { type: 'DROP', t: 29, bt: 129, et: 164.5, source: 'manual' },
  ],
  summary: null,
});

test('writes csv json and png', async () => {
  const dir = join(tempDir('roastd-files-'), 'logs');
  const paths = await writeBatchFiles(dir, batch(), { timeZone: TZ, title: 'T' });
  expect(paths).toEqual({
    csv: join(dir, 'PS-20261208-01.csv'),
    json: join(dir, 'PS-20261208-01.json'),
    png: join(dir, 'PS-20261208-01.png'),
  });
  expect(readFileSync(paths.csv, 'utf8')).toContain('Date:08.12.2026');
  expect(JSON.parse(readFileSync(paths.json, 'utf8')).meta.id).toBe('PS-20261208-01');
  expect([...readFileSync(paths.png).subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(readdirSync(dir).sort()).toEqual(['PS-20261208-01.csv', 'PS-20261208-01.json', 'PS-20261208-01.png']);
});

test('the png is 1600 by 900', async () => {
  const dir = tempDir('roastd-files-');
  const { png } = await writeBatchFiles(dir, batch(), { timeZone: TZ, title: 'T' });
  const buf = readFileSync(png);
  expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([1600, 900]);
});

test('a failed rename removes the tmp file and rejects', async () => {
  const dir = tempDir('roastd-files-');
  mkdirSync(join(dir, 'PS-20261208-01.json')); // a folder where the json belongs: the rename fails
  await expect(writeBatchFiles(dir, batch(), { timeZone: TZ, title: 'T' })).rejects.toThrow();
  expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
});

test('writing into a path that is a file rejects', async () => {
  const dir = tempDir('roastd-files-');
  const file = join(dir, 'not-a-folder');
  writeFileSync(file, 'x');
  await expect(writeBatchFiles(file, batch(), { timeZone: TZ, title: 'T' })).rejects.toThrow();
  expect(readFileSync(file, 'utf8')).toBe('x');
});

test('writeBatchJson replaces an existing json and leaves the other files alone', async () => {
  const dir = tempDir('roastd-files-');
  await writeBatchFiles(dir, batch(), { timeZone: TZ, title: 'T' });
  const csvBefore = readFileSync(join(dir, 'PS-20261208-01.csv'), 'utf8');
  const path = await writeBatchJson(dir, batch(12.9));
  expect(path).toBe(join(dir, 'PS-20261208-01.json'));
  expect(JSON.parse(readFileSync(path, 'utf8')).meta.roastedKg).toBe(12.9);
  expect(readFileSync(join(dir, 'PS-20261208-01.csv'), 'utf8')).toBe(csvBefore);
  expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
});

test('batchTitle is id, lot and the local date', () => {
  expect(batchTitle(batch(), TZ)).toBe('PS-20261208-01 · Cau Dat · 08/12/2026');
  // 2026-12-08 23:30 UTC is already the 9th in Vietnam
  const late = batch();
  late.meta.chargeAt = Date.UTC(2026, 11, 8, 23, 30);
  expect(batchTitle(late, TZ)).toBe('PS-20261208-01 · Cau Dat · 09/12/2026');
});
