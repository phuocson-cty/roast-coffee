import { describe, expect, test } from 'vitest';
import { draftOf, type BatchFieldsValue } from '../src/review/batchEdit';
import { fieldsDirty, warnsOnDiscard, weightDirty } from '../src/review/discard';

const opened: BatchFieldsValue = { species: 'robusta', lot: 'Cau Dat', weightKg: 15 };
const draft = draftOf('vi', opened);

describe('fieldsDirty', () => {
  test('an untouched form, or one typed back to the same values, is clean', () => {
    expect(fieldsDirty(draft, opened)).toBe(false);
    expect(fieldsDirty({ ...draft, lot: ' Cau Dat ' }, opened)).toBe(false);
    expect(fieldsDirty({ ...draft, weight: '15,0' }, opened)).toBe(false);
  });

  test('a changed species, lot or weight is unsaved, and so is a field left unfit to save', () => {
    for (const change of [{ species: null }, { lot: 'Lam Dong' }, { weight: '14' }, { lot: '' }, { weight: '' }, { weight: '1x' }]) {
      expect(fieldsDirty({ ...draft, ...change }, opened), JSON.stringify(change)).toBe(true);
    }
  });
});

describe('weightDirty', () => {
  test('clean while the text is, or means, what the field opened with', () => {
    expect(weightDirty('', '')).toBe(false);
    expect(weightDirty('12,9', '12,9')).toBe(false);
    expect(weightDirty('12,90', '12,9')).toBe(false);
  });

  test('a typed or cleared value is unsaved', () => {
    expect(weightDirty('1', '')).toBe(true);
    expect(weightDirty('abc', '')).toBe(true);
    expect(weightDirty('', '12,9')).toBe(true);
    expect(weightDirty('13', '12,9')).toBe(true);
  });
});

describe('warnsOnDiscard', () => {
  test('warns for unsaved typing only', () => {
    expect(warnsOnDiscard({ dirty: true, saving: false })).toBe(true);
    expect(warnsOnDiscard({ dirty: false, saving: false })).toBe(false);
  });

  test('not while a save is out: its answer says whether anything was lost', () => {
    expect(warnsOnDiscard({ dirty: true, saving: true })).toBe(false);
  });

  test('not after the operator closed the form (Cancel, Esc, the Edit button, a successful save)', () => {
    expect(warnsOnDiscard({ dirty: true, saving: false, closed: true })).toBe(false);
  });
});
