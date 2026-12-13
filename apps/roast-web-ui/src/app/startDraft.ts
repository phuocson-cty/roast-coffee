import { parseDecimal, type Species } from '@roast/core';
import type { Snapshot } from '@roast/protocol/browser';

/**
 * What the operator changed on the next-batch card since the last Charge. A field that was not touched follows the server's
 * defaults, so a number or name carried over from the last batch is never copied into the draft (and cannot go stale).
 */
export interface StartDraft {
  /** The material detail as typed (blank is allowed); null: not touched. */
  lot: string | null;
  /** The weight as typed, kg; null: not touched. */
  kg: string | null;
  /** undefined: not touched. null: the operator cleared the species. */
  species: Species | null | undefined;
}

export const untouchedDraft: StartDraft = { lot: null, kg: null, species: undefined };

/**
 * What Charge will send: the draft over the server's defaults. A blank detail falls back to the server's lot, so Charge never
 * lacks a name. An unparsable weight is NaN: the flow stops on it with `prompt.invalidNumber` (the only reason Charge is refused).
 */
export function draftToDefaults(draft: StartDraft, server: Snapshot['defaults']): { lot: string; weightKg: number; species: Species | null } {
  const typed = draft.lot?.trim() ?? '';
  return {
    lot: typed === '' ? server.lot : typed,
    weightKg: draft.kg === null ? server.weightKg : (parseDecimal(draft.kg) ?? Number.NaN),
    species: draft.species === undefined ? server.species : draft.species,
  };
}

/** The draft starts over when a new batch appears (a Charge, here or on another screen); `seen` is the last batch id seen. */
export function isNewBatch(seen: string | null, batchId: string | null): boolean {
  return batchId !== null && batchId !== seen;
}
