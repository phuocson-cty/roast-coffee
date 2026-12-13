import { describe, expect, test } from 'vitest';
import { addRecent, loadRecent, persistRecent, pushRecent, RECENT_KEY, removeRecent } from '../src/settings/operators';

function memory(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(RECENT_KEY, initial);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    raw: () => data.get(RECENT_KEY),
  };
}

describe('operators', () => {
  test('the storage key', () => {
    expect(RECENT_KEY).toBe('roast.operators');
  });

  test('loadRecent of nothing is empty', () => {
    expect(loadRecent(memory())).toEqual([]);
  });

  test('loadRecent on corrupt JSON is empty', () => {
    expect(loadRecent(memory('{not json'))).toEqual([]);
    expect(loadRecent(memory('"An"'))).toEqual([]);
    expect(loadRecent(memory('{"a":1}'))).toEqual([]);
  });

  test('loadRecent drops entries that are not names', () => {
    expect(loadRecent(memory(JSON.stringify(['An', 3, null, '  ', 'x'.repeat(41), 'Binh'])))).toEqual(['An', 'Binh']);
  });

  test('loadRecent survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {},
    };
    expect(loadRecent(broken)).toEqual([]);
  });

  test('pushRecent puts the newest first and stores it', () => {
    const s = memory();
    expect(pushRecent(s, 'An')).toEqual(['An']);
    expect(pushRecent(s, 'Binh')).toEqual(['Binh', 'An']);
    expect(JSON.parse(s.raw() ?? 'null')).toEqual(['Binh', 'An']);
  });

  test('pushRecent trims', () => {
    expect(pushRecent(memory(), '  An  ')).toEqual(['An']);
  });

  test('pushRecent dedupes case-insensitively and keeps the newest spelling', () => {
    const s = memory();
    pushRecent(s, 'An');
    pushRecent(s, 'Binh');
    expect(pushRecent(s, 'an')).toEqual(['an', 'Binh']);
    expect(pushRecent(s, 'AN')).toEqual(['AN', 'Binh']);
  });

  test('pushRecent keeps at most 8 names, dropping the oldest', () => {
    const s = memory();
    for (let i = 1; i <= 10; i += 1) pushRecent(s, `Op${i}`);
    const list = loadRecent(s);
    expect(list).toHaveLength(8);
    expect(list[0]).toBe('Op10');
    expect(list[7]).toBe('Op3');
  });

  test('pushRecent rejects an empty name and leaves the list alone', () => {
    const s = memory(JSON.stringify(['An']));
    expect(pushRecent(s, '')).toEqual(['An']);
    expect(pushRecent(s, '   ')).toEqual(['An']);
    expect(JSON.parse(s.raw() ?? 'null')).toEqual(['An']);
  });

  test('pushRecent rejects a name over 40 characters and accepts exactly 40', () => {
    const s = memory(JSON.stringify(['An']));
    expect(pushRecent(s, 'x'.repeat(41))).toEqual(['An']);
    const forty = 'y'.repeat(40);
    expect(pushRecent(s, forty)).toEqual([forty, 'An']);
  });

  test('pushRecent still returns the list when the storage refuses to write', () => {
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    expect(pushRecent(full, 'An')).toEqual(['An']);
  });

  test('removeRecent removes case-insensitively and stores', () => {
    const s = memory(JSON.stringify(['An', 'Binh', 'Chi']));
    expect(removeRecent(s, 'bINH')).toEqual(['An', 'Chi']);
    expect(JSON.parse(s.raw() ?? 'null')).toEqual(['An', 'Chi']);
  });

  test('removeRecent of a name that is not there changes nothing', () => {
    const s = memory(JSON.stringify(['An']));
    expect(removeRecent(s, 'Zed')).toEqual(['An']);
  });
});

describe('recents kept in memory when the storage cannot be written', () => {
  const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };

  test('addRecent builds on the list it is given', () => {
    let list: string[] = [];
    list = addRecent(list, 'An');
    list = addRecent(list, 'Binh');
    list = addRecent(list, 'an');
    expect(list).toEqual(['an', 'Binh']);
  });

  test('addRecent ignores a bad name and caps at 8', () => {
    expect(addRecent(['An'], '  ')).toEqual(['An']);
    let list: string[] = [];
    for (let i = 1; i <= 10; i += 1) list = addRecent(list, `Op${i}`);
    expect(list).toHaveLength(8);
    expect(list[0]).toBe('Op10');
  });

  test('persistRecent never throws, and the in-memory list still grows', () => {
    let list: string[] = [];
    for (const n of ['An', 'Binh', 'Chi']) {
      list = addRecent(list, n);
      expect(() => persistRecent(full, list)).not.toThrow();
    }
    expect(list).toEqual(['Chi', 'Binh', 'An']);
  });

  test('persistRecent stores the list', () => {
    const s = memory();
    persistRecent(s, ['An', 'Binh']);
    expect(JSON.parse(s.raw() ?? 'null')).toEqual(['An', 'Binh']);
  });
});
