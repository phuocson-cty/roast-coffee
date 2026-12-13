import { parseDecimal, type Result } from '@roast/core';
import { decimalSeparator, type Locale } from '@roast/i18n';
import { BATCH_KG, type Command } from '@roast/protocol/browser';

/** A typed weight (`12,4` or `12.4`) in kg, or null when it is empty, not a number or outside 0.1 to 100. */
export function parseKg(text: string): number | null {
  const n = parseDecimal(text);
  return n !== null && n >= BATCH_KG.min && n <= BATCH_KG.max ? n : null;
}

/** The stored weight as the field's text: every decimal it has (so Save untouched changes nothing), the locale's separator. */
export function formatKgInput(locale: Locale, kg: number | null): string {
  if (kg === null) return '';
  const s = String(kg);
  return decimalSeparator(locale) === ',' ? s.replace('.', ',') : s;
}

/**
 * Whether the field holds something Save should send: a different weight, or text that is not one. `opened` is the text it
 * started with, or the last one saved.
 */
export function weightDirty(text: string, opened: string): boolean {
  if (text.trim() === opened.trim()) return false;
  const kg = parseKg(text);
  return kg === null || kg !== parseKg(opened);
}

/** Save has nothing to do: the field holds the weight already saved. An empty field is not that: it asks for a number. */
export function nothingToSave(text: string, saved: string): boolean {
  return text.trim() !== '' && !weightDirty(text, saved);
}

export type WeightSave = { ok: true } | { ok: false; error: string };

/**
 * Saves the typed roasted weight with `set_roasted_weight` through `send`: the one place that command is built. A weight that
 * does not parse sends nothing (`invalid` is the text to show); a refusal or a throw is the error text, never an exception.
 * With `saved` (what the field already holds saved), an unchanged weight sends nothing and counts as saved: roastd mails the
 * report when a roasted weight is saved, so saving it again is not harmless.
 */
export async function saveWeight(
  send: (c: Command) => Promise<Result<unknown>>,
  batchId: string,
  text: string,
  invalid: string,
  saved?: string,
): Promise<WeightSave> {
  if (saved !== undefined && nothingToSave(text, saved)) return { ok: true };
  const kg = parseKg(text);
  if (kg === null) return { ok: false, error: invalid };
  try {
    const result = await send({ cmd: 'set_roasted_weight', batchId, kg });
    return result.ok ? { ok: true } : { ok: false, error: result.message };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
