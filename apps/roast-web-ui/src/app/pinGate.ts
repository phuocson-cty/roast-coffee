import type { MessageKey } from '@roast/i18n';
import { attemptPin, type BridgeOpFn, type PinMode, type PinState } from './pinModel';

/** What the PIN dialog shows; `attempt` changes after a refusal so the dialog remounts with empty fields. */
export interface PinAsk {
  mode: PinMode;
  error: MessageKey | null;
  busy: boolean;
  attempt: number;
}

export interface PinGateDeps {
  /** The live PIN state, read synchronously (not a render snapshot): a `pin_required` reply flips it before any waiter runs. */
  getPin(): PinState;
  isConnected(): boolean;
  bridgeOp: BridgeOpFn;
  /** Shows, updates (a new object) or hides (null) the dialog. */
  show(ask: PinAsk | null): void;
}

export interface PinGate {
  /** Resolves true when this connection is unlocked (asking for the PIN if needed), false on cancel, drop or offline. */
  ensureUnlocked(): Promise<boolean>;
  /** OK pressed in the dialog. */
  submit(pin: string, confirm?: string): Promise<void>;
  /** Cancel or Esc. */
  cancel(): void;
  /** The connection dropped: nothing can be answered, so an open dialog gives up. */
  disconnected(): void;
}

/**
 * The life of the PIN dialog as plain functions: one dialog at a time (a second `ensureUnlocked` shares its answer),
 * each ask settles exactly once, and a submit whose answer arrives after the dialog closed is ignored.
 */
export function createPinGate(deps: PinGateDeps): PinGate {
  let open: { ask: PinAsk; promise: Promise<boolean>; settle(ok: boolean): void } | null = null;

  const close = (ok: boolean): void => {
    const cur = open;
    if (!cur) return;
    open = null;
    deps.show(null);
    cur.settle(ok);
  };

  return {
    ensureUnlocked() {
      if (!deps.isConnected()) return Promise.resolve(false);
      const pin = deps.getPin();
      if (pin.unlocked) return Promise.resolve(true);
      if (open) return open.promise;
      let settle: (ok: boolean) => void = () => {};
      const promise = new Promise<boolean>((resolve) => {
        settle = resolve;
      });
      const ask: PinAsk = { mode: pin.set ? 'enter' : 'create', error: null, busy: false, attempt: 0 };
      open = { ask, promise, settle };
      deps.show(ask);
      return promise;
    },

    async submit(pin, confirm) {
      const cur = open;
      if (!cur || cur.ask.busy) return;
      cur.ask = { ...cur.ask, busy: true };
      deps.show(cur.ask);
      const outcome = await attemptPin(cur.ask.mode, pin, confirm, deps.bridgeOp);
      if (open !== cur) return; // closed meanwhile (cancel, or the link dropped)
      if (outcome.kind === 'unlocked') return close(true);
      cur.ask = { mode: outcome.mode, error: outcome.error, busy: false, attempt: cur.ask.attempt + 1 };
      deps.show(cur.ask);
    },

    cancel: () => close(false),
    disconnected: () => close(false),
  };
}
