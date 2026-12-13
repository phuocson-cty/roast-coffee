import { CATALOGS } from './languages.js';

export { CATALOGS } from './languages.js';

/** A registered language. */
export type Locale = keyof typeof CATALOGS;
export type MessageKey = keyof typeof CATALOGS.en;

export const LOCALES = Object.keys(CATALOGS) as [Locale, ...Locale[]];
export const DEFAULT_LOCALE: Locale = 'vi';
export const en: Record<MessageKey, string> = CATALOGS.en;
export const vi: Record<MessageKey, string> = CATALOGS.vi;

export function isLocale(v: unknown): v is Locale {
  return typeof v === 'string' && Object.hasOwn(CATALOGS, v);
}

/** The language's name in that language, as its file gives it. */
export function languageName(locale: Locale): string {
  return t(locale, 'lang.name');
}

const separators = new Map<Locale, ',' | '.'>();

/** The language's decimal separator, from `Intl`. Kept: numbers are formatted many times a second. */
export function decimalSeparator(locale: Locale): ',' | '.' {
  let found = separators.get(locale);
  if (!found) {
    found = new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === 'decimal')?.value === ',' ? ',' : '.';
    separators.set(locale, found);
  }
  return found;
}

/** `catalog`'s phrase for `key`, or `fallback`'s when it has none, with `{name}` placeholders filled; one with no param stays as written. */
export function translate(
  catalog: Partial<Record<MessageKey, string>>,
  fallback: Record<MessageKey, string>,
  key: MessageKey,
  params: Record<string, string | number> = {},
): string {
  return (catalog[key] ?? fallback[key]).replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole,
  );
}

/** Looks up `key` in `locale`, in English where the language has no phrase for it. */
export function t(locale: Locale, key: MessageKey, params: Record<string, string | number> = {}): string {
  return translate(CATALOGS[locale], en, key, params);
}
