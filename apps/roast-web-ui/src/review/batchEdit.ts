import type { Result, Species } from '@roast/core';
import type { Locale } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { formatKgInput, parseKg } from './weightInput';

/** What a batch has now in the three fields an operator may correct. `weightKg` is the GREEN weight (the roasted one is `WeightBox`). */
export interface BatchFieldsValue {
  species: Species | null;
  lot: string;
  weightKg: number;
}

/** What the form holds while it is typed in: the weight stays text until Save. */
export interface BatchFieldsDraft {
  species: Species | null;
  lot: string;
  weight: string;
}

export const draftOf = (locale: Locale, v: BatchFieldsValue): BatchFieldsDraft => ({
  species: v.species,
  lot: v.lot,
  weight: formatKgInput(locale, v.weightKg),
});

export type EditPlan =
  | { kind: 'invalid'; field: 'lot' | 'weight' }
  | { kind: 'unchanged' }
  | { kind: 'update'; cmd: Extract<Command, { cmd: 'update_batch' }> };

/**
 * The `update_batch` for a draft, carrying only the fields that differ from the batch now (so the history records real changes
 * and a Save of an untouched form sends nothing). A blank detail and a weight that is not 0.1 to 100 kg are refused here.
 */
export function planEdit(batchId: string, draft: BatchFieldsDraft, current: BatchFieldsValue): EditPlan {
  const lot = draft.lot.trim();
  if (lot === '') return { kind: 'invalid', field: 'lot' };
  const weightKg = parseKg(draft.weight);
  if (weightKg === null) return { kind: 'invalid', field: 'weight' };
  const cmd: Extract<Command, { cmd: 'update_batch' }> = { cmd: 'update_batch', batchId };
  if (lot !== current.lot) cmd.lot = lot;
  if (draft.species !== current.species) cmd.species = draft.species;
  if (weightKg !== current.weightKg) cmd.weightKg = weightKg;
  return Object.keys(cmd).length === 2 ? { kind: 'unchanged' } : { kind: 'update', cmd };
}

export type EditSave = { ok: true; changed: boolean } | { ok: false; error: string };

export interface EditTexts {
  lotRequired: string;
  invalidNumber: string;
  /** The words for a refusal from roastd. */
  failed(r: Extract<Result<unknown>, { ok: false }>): string;
}

/**
 * Saves a draft with `update_batch` through `send`: the one place that command is built. Nothing changed sends nothing
 * (`changed: false`); an invalid draft sends nothing and gives its message; a refusal or a throw is the error text, never an exception.
 */
export async function saveBatchFields(
  send: (c: Command) => Promise<Result<unknown>>,
  batchId: string,
  draft: BatchFieldsDraft,
  current: BatchFieldsValue,
  text: EditTexts,
): Promise<EditSave> {
  const plan = planEdit(batchId, draft, current);
  if (plan.kind === 'invalid') return { ok: false, error: plan.field === 'lot' ? text.lotRequired : text.invalidNumber };
  if (plan.kind === 'unchanged') return { ok: true, changed: false };
  try {
    const result = await send(plan.cmd);
    return result.ok ? { ok: true, changed: true } : { ok: false, error: text.failed(result) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
