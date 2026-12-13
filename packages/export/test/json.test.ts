import { expect, test } from 'vitest';
import type { BatchData } from '@roast/protocol';
import { batchJson } from '../src/json.js';

const batch = (): BatchData => ({
  meta: {
    id: 'PS-20261208-01', lot: 'Cau Dat', weightKg: 15, roastedKg: null, operator: 'Lan', profileId: 'simulator',
    chargeAt: 1000, endedAt: null, status: 'dropped',
  },
  samples: [{ t: 0, bt: 100, et: 150, ror: null }, { t: 1, bt: 101, et: 150.5, ror: 6 }],
  events: [{ type: 'CHARGE', t: 0, bt: 100, et: 150, source: 'auto' }],
  summary: null,
});

test('json round-trips', () => {
  const b = batch();
  const parsed = JSON.parse(batchJson(b));
  expect(parsed.format).toBe('roast-coffee/batch');
  expect(parsed.version).toBe(1);
  expect(parsed.samples).toHaveLength(b.samples.length);
  expect(parsed.meta).toEqual(b.meta);
  expect(parsed.events).toEqual(b.events);
  expect(parsed.summary).toBeNull();
});

test('json is pretty-printed with 2 spaces and keys in the documented order', () => {
  const s = batchJson(batch());
  expect(s.split('\n')[1]).toBe('  "format": "roast-coffee/batch",');
  expect(Object.keys(JSON.parse(s))).toEqual(['format', 'version', 'meta', 'summary', 'events', 'samples']);
});
