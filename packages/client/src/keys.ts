import type { PillId } from './pills.js';

export type Mode = 'main' | 'confirm' | 'prompt';

export type Intent =
  | { kind: 'run'; index: number }
  | { kind: 'runDefault' }
  | { kind: 'hotkey'; pill: PillId }
  | { kind: 'cancel' }
  | { kind: 'confirm' }
  | { kind: 'none' };

/** What the resolver reads of a key press. */
export interface KeyInfo {
  return?: boolean;
  escape?: boolean;
  ctrl?: boolean;
}

const NONE: Intent = { kind: 'none' };
const CANCEL: Intent = { kind: 'cancel' };

const HOTKEYS: Record<string, PillId> = { t: 'tp', d: 'dry', f: 'fc', s: 'sc' };

function resolveMain(input: string, key: KeyInfo): Intent {
  if (key.return) return { kind: 'runDefault' };
  if (key.escape) return CANCEL;
  if (key.ctrl || input.length !== 1) return NONE;

  // Digits 1 to 6 are the six mark slots, in order.
  if (input >= '1' && input <= '6') return { kind: 'run', index: Number(input) - 1 };
  const letter = input.toLowerCase();
  if (letter === 'x') return CANCEL;
  const pill = HOTKEYS[letter];
  return pill ? { kind: 'hotkey', pill } : NONE;
}

function resolveConfirm(input: string, key: KeyInfo): Intent {
  if (key.return) return { kind: 'confirm' };
  if (key.escape || (!key.ctrl && input.toLowerCase() === 'x')) return CANCEL;
  return NONE;
}

/** Turns one keypress into an intent. A prompt owns its keys. */
export function resolveKey(input: string, key: KeyInfo, mode: Mode): Intent {
  switch (mode) {
    case 'main':
      return resolveMain(input, key);
    case 'confirm':
      return resolveConfirm(input, key);
    case 'prompt':
      return NONE;
  }
}
