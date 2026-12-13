import { describe, expect, test } from 'vitest';
import { blursAfterSend, noteToSend, textAfterSend } from '../src/components/noteSubmit';

describe('noteToSend', () => {
  test('a typed note is sent trimmed', () => {
    expect(noteToSend({ text: '  fs1q xanh đều ', enabled: true, busy: false })).toBe('fs1q xanh đều');
  });

  test('nothing is sent for a blank note, a disabled box, or while a send is out (a double tap)', () => {
    expect(noteToSend({ text: '   ', enabled: true, busy: false })).toBeNull();
    expect(noteToSend({ text: 'x', enabled: false, busy: false })).toBeNull();
    expect(noteToSend({ text: 'x', enabled: true, busy: true })).toBeNull();
  });
});

describe('textAfterSend', () => {
  test('a note that went out clears the field', () => {
    expect(textAfterSend('  fs1q ', 'fs1q', true)).toBe('');
  });

  test('a note that failed stays in the field, exactly as typed', () => {
    expect(textAfterSend('  fs1q ', 'fs1q', false)).toBe('  fs1q ');
  });

  test('text typed while the send was out is never thrown away', () => {
    expect(textAfterSend('fs1q và thêm', 'fs1q', true)).toBe('fs1q và thêm');
  });
});

describe('blursAfterSend', () => {
  test('a send that worked gives up focus, whether the field still holds the text or was cleared by the server push', () => {
    expect(blursAfterSend('  fs1q ', 'fs1q', true)).toBe(true);
    expect(blursAfterSend('', 'fs1q', true)).toBe(true);
  });

  test('not after a failure, and not while something new is being typed', () => {
    expect(blursAfterSend('fs1q', 'fs1q', false)).toBe(false);
    expect(blursAfterSend('fs1q more', 'fs1q', true)).toBe(false);
  });
});
