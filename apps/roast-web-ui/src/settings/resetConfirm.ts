import { isRoasting, type SessionState } from '@roast/core';

/**
 * Whether what was typed confirms the reset: the catalog word, ignoring case and surrounding spaces. An empty word never
 * matches, so a missing catalog entry cannot open the gate.
 */
export function resetAllowed(typed: string, word: string): boolean {
  const want = word.trim().toLowerCase();
  return want !== '' && typed.trim().toLowerCase() === want;
}

/** What the Settings screen may offer in the current roast state. roastd refuses a reset while a roast runs, so the card says so up front. */
export function settingsAvailability(state: SessionState): { resetAllowed: boolean } {
  return { resetAllowed: !isRoasting(state) };
}
