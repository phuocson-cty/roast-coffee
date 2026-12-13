/** `2026-12-09` as `09/12/2026` (the order of the summary heading); anything else is returned as it is. */
export function dayLabel(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : day;
}
