import { describe, expect, test } from 'vitest';
import { draftToDefaults, isNewBatch, untouchedDraft, type StartDraft } from '../src/app/startDraft';

const server = { lot: 'Cau Dat', weightKg: 12.5, species: 'robusta' as const };
const draft = (over: Partial<StartDraft>): StartDraft => ({ ...untouchedDraft, ...over });

describe('draftToDefaults', () => {
  test('an untouched draft equals the server defaults', () => {
    expect(draftToDefaults(untouchedDraft, server)).toEqual(server);
    expect(draftToDefaults(untouchedDraft, { lot: 'Batch-3', weightKg: 15, species: null })).toEqual({ lot: 'Batch-3', weightKg: 15, species: null });
  });

  test('comma decimals parse (12,5)', () => {
    expect(draftToDefaults(draft({ kg: '12,5' }), server).weightKg).toBe(12.5);
    expect(draftToDefaults(draft({ kg: ' 9.25 ' }), server).weightKg).toBe(9.25);
  });

  test('an unparsable kg gives NaN', () => {
    for (const kg of ['', 'abc', '12,5kg', '1,2,3', '-3']) {
      expect(draftToDefaults(draft({ kg }), server).weightKg, kg).toBeNaN();
    }
  });

  test('a blank detail falls back to the server lot', () => {
    for (const lot of ['', '   ']) expect(draftToDefaults(draft({ lot }), server).lot).toBe('Cau Dat');
    expect(draftToDefaults(draft({ lot: '  Buon Ma Thuot ' }), server).lot).toBe('Buon Ma Thuot');
  });

  test('a species the operator picked or cleared wins over the server', () => {
    expect(draftToDefaults(draft({ species: 'arabica' }), server).species).toBe('arabica');
    expect(draftToDefaults(draft({ species: null }), server).species).toBeNull();
    expect(draftToDefaults(draft({ species: undefined }), server).species).toBe('robusta');
  });

  test('each field is independent', () => {
    expect(draftToDefaults(draft({ kg: '10' }), server)).toEqual({ lot: 'Cau Dat', weightKg: 10, species: 'robusta' });
  });
});

describe('isNewBatch', () => {
  test('only a different batch id resets the draft, never a batch going away', () => {
    expect(isNewBatch(null, 'PS-1')).toBe(true);
    expect(isNewBatch('PS-1', 'PS-2')).toBe(true);
    expect(isNewBatch('PS-1', 'PS-1')).toBe(false);
    expect(isNewBatch('PS-1', null)).toBe(false); // the summary was dismissed: what was typed for the next batch stays
    expect(isNewBatch(null, null)).toBe(false);
  });
});
