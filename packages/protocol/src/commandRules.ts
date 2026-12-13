/**
 * The limits roastd puts on what a button press carries, written once so that a screen can never be stricter or looser
 * than roastd. Browser-safe: no Node imports.
 */

/** A weight in kilograms: the charge and the roasted weight. */
export const BATCH_KG = { min: 0.1, max: 100 } as const;
/** Characters of the beans' name. */
export const LOT_MAX = 80;
/** Characters of a note, and of the words beside gas and air. */
export const NOTE_MAX = 500;
/** Characters of the name of whoever presses the buttons. */
export const OPERATOR_MAX = 40;

/**
 * The name roastd offers for a batch when nothing was typed (`Batch-7`). It says nothing about the beans, so it is not carried
 * over to the next Charge, and a screen shows it as a hint rather than as typed text.
 */
export const isPlaceholderLot = (lot: string): boolean => /^Batch-\d+$/.test(lot);
