import { isLocale, type Locale } from '@roast/i18n';

export const LANGUAGE_STORAGE_KEY = 'roast.language';

/** The language picked on this device, or null: it then follows the roastery's. */
export function loadLanguage(storage: Pick<Storage, 'getItem'>): Locale | null {
  try {
    const stored = storage.getItem(LANGUAGE_STORAGE_KEY);
    return isLocale(stored) ? stored : null;
  } catch {
    return null;
  }
}
