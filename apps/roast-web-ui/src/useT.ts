import { t, type Locale, type MessageKey } from '@roast/i18n';

/** A translator bound to `locale`. */
export function useT(locale: Locale): (key: MessageKey, params?: Record<string, string | number>) => string {
  return (key, params) => t(locale, key, params);
}
