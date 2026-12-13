/** Parses a decimal typed with `,` or `.` ("12,9" -> 12.9). Empty or non-numeric text gives null. */
export function parseDecimal(text: string): number | null {
  const s = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  return Number(s);
}

const GAS_PREFIXES = new Set(['g', 'gas']);
const AIR_PREFIXES = new Set(['a', 'air', 'gió', 'gio']);

/**
 * Parses a gas/air entry such as "60% / air 3", "g60 a3", "gas 60", "gió 4" or "60 3".
 * Tokens split on whitespace and "/"; "%" is ignored. A number after a `g`/`gas` prefix is gas, after `a`/`air`/`gió`/`gio`
 * is air; a bare number fills gas first, then air. Either value may be absent but not both; each must be 0-100.
 * Anything else (a third number, an unknown word, a prefix with no number) gives null.
 */
export function parseGasAir(text: string): { gas?: number; air?: number; text: string } | null {
  const trimmed = text.trim();
  const tokens = trimmed.replaceAll('%', '').split(/[\s/]+/).filter((tok) => tok !== '');
  let gas: number | undefined;
  let air: number | undefined;

  const assign = (target: 'gas' | 'air' | 'bare', raw: string): boolean => {
    const n = parseDecimal(raw);
    if (n === null || n > 100) return false;
    const slot = target === 'bare' ? (gas === undefined ? 'gas' : 'air') : target;
    if ((slot === 'gas' ? gas : air) !== undefined) return false;
    if (slot === 'gas') gas = n;
    else air = n;
    return true;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!.toLowerCase();
    const joined = /^(gas|gió|gio|air|g|a)(.+)$/u.exec(tok);
    if (parseDecimal(tok) !== null) {
      if (!assign('bare', tok)) return null;
    } else if (GAS_PREFIXES.has(tok) || AIR_PREFIXES.has(tok)) {
      const next = tokens[++i];
      if (next === undefined || !assign(GAS_PREFIXES.has(tok) ? 'gas' : 'air', next)) return null;
    } else if (joined) {
      const prefix = joined[1]!;
      if (!assign(GAS_PREFIXES.has(prefix) ? 'gas' : 'air', joined[2]!)) return null;
    } else {
      return null;
    }
  }

  if (gas === undefined && air === undefined) return null;
  return { ...(gas !== undefined && { gas }), ...(air !== undefined && { air }), text: trimmed };
}
