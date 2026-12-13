import { describe, expect, test } from 'vitest';
import type { ChipId } from '@roast/client';
import { loadConfirmed, saveConfirmed } from '../src/app/chipState';

const memory = (): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

describe('chip state', () => {
  test('round-trips', () => {
    const s = memory();
    saveConfirmed(s, 'PS-1', new Set<ChipId>(['material', 'kg']));
    expect([...loadConfirmed(s, 'PS-1')].sort()).toEqual(['kg', 'material']);
    expect(s.data.has('roast.chips.PS-1')).toBe(true);
  });

  test('each batch has its own answers, and an unknown batch has none', () => {
    const s = memory();
    saveConfirmed(s, 'PS-1', new Set<ChipId>(['kg']));
    expect([...loadConfirmed(s, 'PS-2')]).toEqual([]);
    expect([...loadConfirmed(s, 'PS-1')]).toEqual(['kg']);
  });

  test('a corrupt or unknown value reads as empty', () => {
    for (const raw of ['', '{', 'null', '5', '"kg"', '{"kg":true}', '["bogus"]', '[1,null]']) {
      const s = memory();
      s.data.set('roast.chips.PS-1', raw);
      expect([...loadConfirmed(s, 'PS-1')], raw).toEqual([]);
    }
  });

  test('a known id next to an unknown one keeps the known one', () => {
    const s = memory();
    s.data.set('roast.chips.PS-1', '["kg","bogus"]');
    expect([...loadConfirmed(s, 'PS-1')]).toEqual(['kg']);
  });

  test('a failing storage is swallowed', () => {
    const boom = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect([...loadConfirmed(boom, 'PS-1')]).toEqual([]);
    expect(() => saveConfirmed(boom, 'PS-1', new Set<ChipId>(['kg']))).not.toThrow();
  });
});
