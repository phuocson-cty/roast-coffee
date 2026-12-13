import type { Result } from '@roast/core';
import { PIN_GATED_COMMANDS, type Command } from '@roast/protocol/browser';

export type SendFn = (c: Command) => Promise<Result<unknown>>;

/** The bridge's answer to a gated command on a locked connection (the lock was lost after the dialog, or never taken). */
const PIN_REQUIRED = 'pin_required';

/**
 * Wraps `send` so the settings and e-mail commands (`PIN_GATED_COMMANDS`) ask for the PIN first. Every call yields exactly one result (the flow contract):
 * a cancelled or failed PIN gives a failed result, a `pin_required` reply gets one more PIN prompt and one retry, and
 * the second reply is returned as it is. Other commands pass straight through.
 * `cancelledMessage(command)` is the text of the failed result when the operator closes the PIN dialog (it can differ for mail and settings).
 */
export function gateSend(send: SendFn, ensureUnlocked: () => Promise<boolean>, cancelledMessage: (c: Command) => string = () => 'cancelled'): SendFn {
  /** `null`: the PIN is confirmed; otherwise the result to return instead. */
  const unlock = async (c: Command): Promise<Result<never> | null> => {
    try {
      return (await ensureUnlocked()) ? null : { ok: false, code: 'BAD_REQUEST', message: cancelledMessage(c) };
    } catch (err) {
      return { ok: false, code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) };
    }
  };

  return async (c) => {
    if (!PIN_GATED_COMMANDS.has(c.cmd)) return send(c);
    const first = await unlock(c);
    if (first) return first;
    const reply = await send(c);
    if (reply.ok || reply.message !== PIN_REQUIRED) return reply;
    const again = await unlock(c);
    if (again) return again;
    return send(c);
  };
}
