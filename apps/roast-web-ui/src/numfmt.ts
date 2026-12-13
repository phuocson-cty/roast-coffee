import { decimalSeparator, type Locale } from '@roast/i18n';

const MISSING = '—';

const finite = (v: number | null): v is number => v !== null && Number.isFinite(v);

/** `digits` decimals with the language's decimal separator and no thousands separator. A missing or non-finite value is a dash. */
export function formatNumber(locale: Locale, v: number | null, digits: number): string {
  if (!finite(v)) return MISSING;
  const s = v.toFixed(digits);
  return decimalSeparator(locale) === ',' ? s.replace('.', ',') : s;
}

/** As `formatNumber`, with a leading `+` for zero or positive; a value that rounds to zero shows as +0.0 (never -0.0). */
export function formatSigned(locale: Locale, v: number | null, digits: number): string {
  if (!finite(v)) return MISSING;
  const rounded = Number(v.toFixed(digits));
  const s = formatNumber(locale, rounded === 0 ? 0 : v, digits);
  return rounded >= 0 ? `+${s}` : s;
}

/**
 * Messages built by the shared reducer print numbers with a point. For a decimal-comma language, the comma goes into the numbers that
 * carry a unit (°C, °, %, kg); ids, addresses, times and other dots are left alone. Other text is unchanged.
 */
export function localizeDecimals(locale: Locale, text: string): string {
  if (decimalSeparator(locale) !== ',') return text;
  return text.replace(/(\d)\.(\d+)(?=\s?(?:°C|°|%|kg))/g, '$1,$2');
}
