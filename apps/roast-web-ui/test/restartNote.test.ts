import { describe, expect, test } from 'vitest';
import { noteAfterSave, noteOnLink } from '../src/settings/restart';

describe('the pending-restart note', () => {
  test('a save that needs a restart raises the note, one that does not clears it', () => {
    expect(noteAfterSave({ restartRequired: true })).toEqual({ sawOffline: false });
    expect(noteAfterSave({ restartRequired: false })).toBeNull();
  });
  test('the note stays while the link stays up (the snapshot every save pushes does not end it)', () => {
    const n = noteAfterSave({ restartRequired: true });
    expect(noteOnLink(n, false)).toEqual({ sawOffline: false });
  });
  test('it ends when the link was down and came back', () => {
    let n = noteAfterSave({ restartRequired: true });
    n = noteOnLink(n, true);
    expect(n).toEqual({ sawOffline: true });
    expect(noteOnLink(n, true)).toEqual({ sawOffline: true });
    expect(noteOnLink(n, false)).toBeNull();
  });
  test('while a roast runs the link edges are ignored: the engine restarts only after the roast', () => {
    let n = noteAfterSave({ restartRequired: true });
    n = noteOnLink(n, true, true);
    expect(n).toEqual({ sawOffline: false });
    expect(noteOnLink(n, false, true)).toEqual({ sawOffline: false });
    // the roast ended and then the link dropped and came back
    n = noteOnLink(n, true, false);
    expect(noteOnLink(n, false, false)).toBeNull();
  });
  test('no note stays no note', () => {
    expect(noteOnLink(null, true)).toBeNull();
    expect(noteOnLink(null, false)).toBeNull();
  });
});
