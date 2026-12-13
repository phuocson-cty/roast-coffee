import { en, vi, type Locale, type MessageKey } from './catalog.js';

export { en, vi, type Locale, type MessageKey } from './catalog.js';

const catalogs: Record<Locale, Record<MessageKey, string>> = { en, vi };

/** Looks up `key` in `locale` and fills `{name}` placeholders; a placeholder with no param stays as written. */
export function t(locale: Locale, key: MessageKey, params: Record<string, string | number> = {}): string {
  return catalogs[locale][key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole,
  );
}
