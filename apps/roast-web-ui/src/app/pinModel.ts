import type { Result } from '@roast/core';
import type { MessageKey } from '@roast/i18n';

/** What the bridge last said about this connection. */
export interface PinState {
  set: boolean;
  unlocked: boolean;
}

/** Before the first `bridge_status` and while disconnected: nothing is known, so nothing is unlocked. */
export const NO_PIN: PinState = { set: false, unlocked: false };

export type PinMode = 'enter' | 'create' | 'change';

export type BridgeOpFn = (op: 'unlock' | 'set_pin' | 'lock', args: { pin?: string; current?: string }) => Promise<Result<unknown>>;

/** The `{ pinSet, unlocked }` of a bridge result, or null when the data is not that. */
export function pinFromData(data: unknown): PinState | null {
  if (typeof data !== 'object' || data === null) return null;
  const { pinSet, unlocked } = data as { pinSet?: unknown; unlocked?: unknown };
  return typeof pinSet === 'boolean' && typeof unlocked === 'boolean' ? { set: pinSet, unlocked } : null;
}

/** The text for a bridge refusal. Anything unknown (a dropped link, a store failure) gets the generic line. */
export function pinErrorKey(reason: string): MessageKey {
  switch (reason) {
    case 'wrong_pin':
      return 'web.pin.wrong';
    case 'locked_out':
      return 'web.pin.lockedOut';
    case 'invalid_pin':
      return 'web.pin.invalid';
    default:
      return 'web.pin.failed';
  }
}

export type PinOutcome = { kind: 'unlocked' } | { kind: 'retry'; mode: PinMode; error: MessageKey | null };

const PIN_PATTERN = /^\d{4,8}$/;

/**
 * One press of OK in the PIN dialog. Checks what the browser can check (4 to 8 digits, the confirm field), then asks the
 * bridge. `already_set` while creating means another tab set a PIN first: the dialog turns into the enter dialog.
 * `change` (opened from Settings, never by the gate) also needs the current PIN; a wrong one counts toward the shared
 * lock-out, so a current PIN that cannot be a PIN is refused here without asking.
 */
export async function attemptPin(mode: PinMode, pin: string, confirm: string | undefined, bridgeOp: BridgeOpFn, current?: string): Promise<PinOutcome> {
  if (mode === 'change' && (current === undefined || !PIN_PATTERN.test(current))) return { kind: 'retry', mode, error: 'web.pin.invalid' };
  if (!PIN_PATTERN.test(pin)) return { kind: 'retry', mode, error: 'web.pin.invalid' };
  if ((mode === 'create' || mode === 'change') && confirm !== pin) return { kind: 'retry', mode, error: 'web.pin.mismatch' };
  let r: Result<unknown>;
  try {
    if (mode === 'enter') r = await bridgeOp('unlock', { pin });
    else if (mode === 'create') r = await bridgeOp('set_pin', { pin });
    else r = await bridgeOp('set_pin', { pin, current });
  } catch {
    return { kind: 'retry', mode, error: 'web.pin.failed' };
  }
  if (r.ok) return { kind: 'unlocked' };
  if (mode === 'create' && r.message === 'already_set') return { kind: 'retry', mode: 'enter', error: null };
  return { kind: 'retry', mode, error: pinErrorKey(r.message) };
}
