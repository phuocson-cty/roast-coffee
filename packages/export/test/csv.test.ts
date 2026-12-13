import { expect, test } from 'vitest';
import type { BatchData } from '@roast/protocol';
import type { RoastEvent, Sample } from '@roast/core';
import { artisanCsv } from '../src/csv.js';

const TZ = 'Asia/Ho_Chi_Minh';

const ev = (type: RoastEvent['type'], t: number): RoastEvent => ({ type, t, bt: 100, et: 130, source: 'auto' });

const fixture = (): BatchData => {
  const samples: Sample[] = [];
  for (let t = -2; t <= 600; t++) samples.push({ t, bt: 100 + t / 10, et: 150 + t / 10, ror: null });
  return {
    meta: {
      id: 'PS-20261208-01', lot: 'Cau Dat', weightKg: 15, roastedKg: 12.5, operator: 'Lan', profileId: 'simulator',
      chargeAt: Date.parse('2026-12-08T01:00:05Z'), endedAt: null, status: 'dropped',
    },
    samples,
    events: [ev('CHARGE', 0), ev('TP', 90), ev('DRY_END', 270), ev('FC', 480), ev('DROP', 600)],
    summary: null,
  };
};

const lines = (csv: string): string[] => csv.split('\r\n');
const rows = (csv: string): string[][] => lines(csv).slice(2).filter((l) => l !== '').map((l) => l.split('\t'));

test('header line has the 12 Artisan cells', () => {
  const l1 = lines(artisanCsv(fixture(), TZ))[0]!;
  expect(l1.split('\t')).toEqual([
    'Date:08.12.2026', 'Unit:C', 'CHARGE:00:02', 'TP:01:32', 'DRYe:04:32', 'FCs:08:02',
    'FCe:', 'SCs:', 'SCe:', 'DROP:10:02', 'COOL:', 'Time:08:00',
  ]);
});

test('column line is Time1 Time2 ET BT Event', () => {
  expect(lines(artisanCsv(fixture(), TZ))[1]).toBe('Time1\tTime2\tET\tBT\tEvent');
});

test('time2 is empty before charge', () => {
  const r = rows(artisanCsv(fixture(), TZ));
  expect(r[0]![0]).toBe('00:00');
  expect(r[0]![1]).toBe('');
  expect(r[1]![1]).toBe('');
  expect(r[2]![1]).toBe('00:00');
});

test('events label the matching rows', () => {
  const r = rows(artisanCsv(fixture(), TZ));
  const eventAt = (time2: string) => r.find((c) => c[1] === time2)![4];
  expect(eventAt('00:00')).toBe('CHARGE');
  expect(eventAt('01:30')).toBe('TP');
  expect(eventAt('04:30')).toBe('DRY End');
  expect(eventAt('08:00')).toBe('FCs');
  expect(eventAt('10:00')).toBe('DROP');
  expect(r.filter((c) => c[4] !== '')).toHaveLength(5);
});

test('a null reading is written as -1', () => {
  const b = fixture();
  b.samples[5] = { t: 3, bt: null, et: null, ror: null };
  const r = rows(artisanCsv(b, TZ));
  expect(r[5]!.slice(2, 4)).toEqual(['-1', '-1']);
  expect(r[6]![2]).toBe('150.4');
});

test('one row per second', () => {
  const b = fixture();
  b.samples = [
    { t: 10.2, bt: 100, et: 150, ror: null },
    { t: 10.7, bt: 101, et: 151, ror: null },
    { t: 11.3, bt: 102, et: 152, ror: null },
  ];
  const r = rows(artisanCsv(b, TZ));
  expect(r).toHaveLength(2);
  expect(r[0]![3]).toBe('100.0');
  expect(r.map((c) => c[0])).toEqual(['00:00', '00:01']);
});

test('minutes past 99 are not cut and seconds round half up', () => {
  const b = fixture();
  b.samples = [{ t: 0, bt: 1, et: 2, ror: null }, { t: 6001, bt: 1, et: 2, ror: null }];
  b.events = [ev('CHARGE', 0), ev('DROP', 6000.5)];
  const l1 = lines(artisanCsv(b, TZ))[0]!.split('\t');
  expect(l1[9]).toBe('DROP:100:01');
});

test('a batch with no charge event treats t = 0 as charge', () => {
  const b = fixture();
  b.events = [ev('DROP', 600)];
  expect(lines(artisanCsv(b, TZ))[0]!.split('\t')[2]).toBe('CHARGE:00:02');
});

test('gas, air and note events are not written', () => {
  const b = fixture();
  b.events.push(ev('GAS_AIR', 100), ev('NOTE', 120));
  const r = rows(artisanCsv(b, TZ));
  expect(r.filter((c) => c[4] !== '')).toHaveLength(5);
});

test('readings use decimal points and one decimal', () => {
  const b = fixture();
  b.samples = [{ t: 0, bt: 199.96, et: 230, ror: null }];
  expect(rows(artisanCsv(b, TZ))[0]!.slice(2, 4)).toEqual(['230.0', '200.0']);
});

const sampleAt = (t: number): Sample => ({ t, bt: 100 + t, et: 150 + t, ror: null });
const withSamples = (ts: number[], events: RoastEvent[]): BatchData => ({ ...fixture(), samples: ts.map(sampleAt), events });
const header = (csv: string): string[] => lines(csv)[0]!.split('\t');
const labelRows = (csv: string): string[][] => rows(csv).filter((c) => c[4] !== '');

test('an off-grid event lands on the next row', () => {
  const b = withSamples([0, 1, 2, 3, 4, 6, 7, 8], [ev('CHARGE', 0), ev('TP', 5)]);
  const csv = artisanCsv(b, TZ);
  const tp = labelRows(csv).find((c) => c[4] === 'TP')!;
  expect(tp[0]).toBe('00:06');
  expect(header(csv)[3]).toBe('TP:00:06');
});

test('a drop after the last sample lands on the last row', () => {
  const b = withSamples([0, 1, 2, 3, 4, 5], [ev('CHARGE', 0), ev('DROP', 5.6)]);
  const csv = artisanCsv(b, TZ);
  const all = rows(csv);
  expect(all[all.length - 1]![4]).toBe('DROP');
  expect(all[all.length - 1]![0]).toBe('00:05');
  expect(header(csv)[9]).toBe('DROP:00:05');
});

test('a later event on an occupied row moves to the next free row', () => {
  const b = withSamples([0, 1, 2, 3], [ev('CHARGE', 0), ev('TP', 1), ev('DRY_END', 1)]);
  const csv = artisanCsv(b, TZ);
  expect(rows(csv).map((c) => c[4])).toEqual(['CHARGE', 'TP', 'DRY End', '']);
  expect(header(csv)[3]).toBe('TP:00:01');
  expect(header(csv)[4]).toBe('DRYe:00:02');
});

test('an event with no free row left is dropped from rows and header', () => {
  const b = withSamples([0, 1], [ev('CHARGE', 0), ev('TP', 1), ev('FC', 1)]);
  const csv = artisanCsv(b, TZ);
  expect(rows(csv).map((c) => c[4])).toEqual(['CHARGE', 'TP']);
  expect(header(csv)[5]).toBe('FCs:');
});

test('every data row has 5 cells', () => {
  const b = withSamples([0, 1, 2, 4, 5], [ev('CHARGE', 0), ev('TP', 3), ev('DROP', 5.4)]);
  b.samples[2] = { t: 2, bt: null, et: null, ror: null };
  const all = rows(artisanCsv(b, TZ));
  expect(all.length).toBe(5);
  for (const r of all) expect(r).toHaveLength(5);
});
