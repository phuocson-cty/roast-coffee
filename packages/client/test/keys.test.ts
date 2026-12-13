import { describe, expect, it } from 'vitest';
import { resolveKey, type Intent, type KeyInfo } from '../src/keys.js';

const none: Intent = { kind: 'none' };

describe('resolveKey', () => {
  const mainCases: Array<[string, string, KeyInfo, Intent]> = [
    ['enter', '', { return: true }, { kind: 'runDefault' }],
    ['enter with carriage return', '\r', { return: true }, { kind: 'runDefault' }],
    ['digit 1', '1', {}, { kind: 'run', index: 0 }],
    ['digit 6', '6', {}, { kind: 'run', index: 5 }],
    ['digit 7 is no slot', '7', {}, none],
    ['digit 8 is no slot', '8', {}, none],
    ['digit 9 is no slot', '9', {}, none],
    ['digit 0', '0', {}, none],
    ['t', 't', {}, { kind: 'hotkey', pill: 'tp' }],
    ['T', 'T', {}, { kind: 'hotkey', pill: 'tp' }],
    ['d', 'd', {}, { kind: 'hotkey', pill: 'dry' }],
    ['f', 'f', {}, { kind: 'hotkey', pill: 'fc' }],
    ['F', 'F', {}, { kind: 'hotkey', pill: 'fc' }],
    ['s', 's', {}, { kind: 'hotkey', pill: 'sc' }],
    ['g is no hotkey any more (the web screen records no gas or air)', 'g', {}, none],
    ['n is no hotkey any more (the note field opens from its own button)', 'n', {}, none],
    ['w is no hotkey any more (the weight is typed in the last-batch strip)', 'w', {}, none],
    ['x', 'x', {}, { kind: 'cancel' }],
    ['X', 'X', {}, { kind: 'cancel' }],
    ['escape', '', { escape: true }, { kind: 'cancel' }],
    ['slash', '/', {}, none],
    ['q', 'q', {}, none],
    ['ctrl-c is the browser’s', 'c', { ctrl: true }, none],
    ['multi-character input', 'fs', {}, none],
    ['unmapped letter', 'z', {}, none],
    ['ctrl-t is not a hotkey', 't', { ctrl: true }, none],
  ];

  it.each(mainCases)('main-mode keys: %s', (_name, input, key, expected) => {
    expect(resolveKey(input, key, 'main')).toEqual(expected);
  });

  const confirmCases: Array<[string, string, KeyInfo, Intent]> = [
    ['enter', '', { return: true }, { kind: 'confirm' }],
    ['enter with carriage return', '\r', { return: true }, { kind: 'confirm' }],
    ['x', 'x', {}, { kind: 'cancel' }],
    ['X', 'X', {}, { kind: 'cancel' }],
    ['escape', '', { escape: true }, { kind: 'cancel' }],
    ['ctrl-x is the browser’s', 'x', { ctrl: true }, none],
    ['q', 'q', {}, none],
    ['digit', '1', {}, none],
    ['hotkey f', 'f', {}, none],
  ];

  it.each(confirmCases)('confirm-mode keys: %s', (_name, input, key, expected) => {
    expect(resolveKey(input, key, 'confirm')).toEqual(expected);
  });

  it('hotkeys are inert while a prompt is open', () => {
    for (const input of ['f', 's', 'q', '1', 'x', 'đ']) {
      expect(resolveKey(input, {}, 'prompt')).toEqual(none);
    }
    expect(resolveKey('', { return: true }, 'prompt')).toEqual(none);
    expect(resolveKey('', { escape: true }, 'prompt')).toEqual(none);
  });
});
