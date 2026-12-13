import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { Intent } from '@roast/client';
import { blockedByEditPanel, blockedOnDetails, closesEditPanel, countsAsDismiss, isDismissPress } from '../src/app/useHotkeys';

const intents: Record<string, Intent> = {
  cancel: { kind: 'cancel' },
  confirm: { kind: 'confirm' },
  run: { kind: 'run', index: 0 },
  runDefault: { kind: 'runDefault' },
  hotkey: { kind: 'hotkey', pill: 'tp' },
  none: { kind: 'none' },
};

describe('blockedByEditPanel', () => {
  test('with the edit panel open, Esc and x (the cancel intent) belong to the panel, wherever focus is', () => {
    expect(blockedByEditPanel(intents.cancel!, true)).toBe(true);
  });

  test('with the panel closed nothing is blocked', () => {
    for (const intent of Object.values(intents)) expect(blockedByEditPanel(intent, false)).toBe(false);
  });

  test('the panel keeps only the cancel intent: other keys are not its business', () => {
    for (const k of ['confirm', 'run', 'runDefault', 'hotkey', 'none']) expect(blockedByEditPanel(intents[k]!, true)).toBe(false);
  });
});

describe('closesEditPanel', () => {
  const key = (k: string, over: Partial<{ defaultPrevented: boolean; repeat: boolean }> = {}) => ({ key: k, defaultPrevented: false, repeat: false, ...over });

  test('Esc closes the open panel wherever focus is', () => {
    expect(closesEditPanel(key('Escape'))).toBe(true);
  });

  test('other keys, a repeat, and an Esc somebody else already used (a dialog) do not', () => {
    expect(closesEditPanel(key('x'))).toBe(false);
    expect(closesEditPanel(key('Enter'))).toBe(false);
    expect(closesEditPanel(key('Escape', { repeat: true }))).toBe(false);
    expect(closesEditPanel(key('Escape', { defaultPrevented: true }))).toBe(false);
  });
});

describe('blockedOnDetails', () => {
  test('while the Details screen is open no key presses a mark: Enter, the digits and t d f s are left alone', () => {
    for (const k of ['runDefault', 'run', 'hotkey', 'confirm']) expect(blockedOnDetails(intents[k]!, true), k).toBe(true);
  });

  test('x and Esc (the cancel intent) work as before, and with the screen closed nothing is blocked', () => {
    expect(blockedOnDetails(intents.cancel!, true)).toBe(false);
    for (const intent of Object.values(intents)) expect(blockedOnDetails(intent, false)).toBe(false);
  });
});

describe('isDismissPress', () => {
  class Element {
    isContentEditable = false;
    constructor(readonly tagName: string) {}
  }
  beforeAll(() => void vi.stubGlobal('HTMLElement', Element));
  afterAll(() => void vi.unstubAllGlobals());

  const press = (key: string, over: { tag?: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean } = {}) =>
    ({ key, ctrlKey: false, altKey: false, metaKey: false, target: new Element(over.tag ?? 'BODY'), ...over }) as unknown as KeyboardEvent;

  test('Esc and x outside a field are the press that dismisses the summary', () => {
    for (const k of ['Escape', 'x', 'X']) expect(isDismissPress(press(k)), k).toBe(true);
    expect(isDismissPress(press('Escape', { tag: 'BUTTON' }))).toBe(true);
  });

  test('it does not count while a dialog or an open panel owns Esc: that press dismisses nothing', () => {
    for (const k of ['Escape', 'x']) {
      expect(countsAsDismiss(press(k), true), k).toBe(false);
      expect(countsAsDismiss(press(k), false), k).toBe(true);
    }
    expect(countsAsDismiss(press('t'), false)).toBe(false);
  });

  test('a press the roast screen has already taken (defaultPrevented) still counts: that is the dismissal itself', () => {
    expect(countsAsDismiss({ ...press('Escape'), key: 'Escape', defaultPrevented: true } as unknown as KeyboardEvent, false)).toBe(true);
  });

  test('other keys, browser shortcuts and keys typed in a field are not', () => {
    for (const k of ['Enter', 't', '1']) expect(isDismissPress(press(k)), k).toBe(false);
    expect(isDismissPress(press('x', { ctrlKey: true }))).toBe(false);
    expect(isDismissPress(press('x', { metaKey: true }))).toBe(false);
    expect(isDismissPress(press('Escape', { tag: 'INPUT' }))).toBe(false);
  });
});
