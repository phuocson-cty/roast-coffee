import type { Result } from '@roast/core';
import type { Command, MachinesResult, PublicSettings } from '@roast/protocol/browser';

type Failure = Extract<Result<unknown>, { ok: false }>;

export type LoadOutcome =
  | { ok: true; settings: PublicSettings; machines: MachinesResult | null; machinesError: Failure | null }
  | { ok: false; result: Failure };

/** Runs one command; a send that throws is a failed result, so callers never need a try/catch. */
async function run(send: (c: Command) => Promise<Result<unknown>>, c: Command): Promise<Result<unknown>> {
  try {
    return await send(c);
  } catch (err) {
    return { ok: false, code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Reads the settings, then (only after that answer) the machine list. Both are PIN-gated: the first may ask for the PIN,
 * and the second then finds the connection unlocked, so one dialog is enough. A failed machine list keeps the settings.
 */
export async function loadSettings(send: (c: Command) => Promise<Result<unknown>>): Promise<LoadOutcome> {
  const first = await run(send, { cmd: 'get_settings' });
  if (!first.ok) return { ok: false, result: first };
  const settings = first.value as PublicSettings;
  const second = await run(send, { cmd: 'list_machines' });
  if (!second.ok) return { ok: true, settings, machines: null, machinesError: second };
  return { ok: true, settings, machines: second.value as MachinesResult, machinesError: null };
}
