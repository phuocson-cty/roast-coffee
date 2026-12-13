const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Seconds → "MM:SS" (minutes keep growing past 59; negative values get a leading "-"). */
export function formatElapsed(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const whole = Math.floor(Math.abs(seconds));
  return `${sign}${pad(Math.floor(whole / 60))}:${pad(whole % 60)}`;
}

/** `<PREFIX>-YYYYMMDD-NN`; NN has at least two digits. */
export function formatBatchId(
  prefix: string,
  date: { year: number; month: number; day: number },
  seq: number,
): string {
  return `${prefix}-${date.year}${pad(date.month)}${pad(date.day)}-${pad(seq)}`;
}

/** Seconds between CHARGE and `atMs`, rounded to 0.1 s. */
export function elapsedSeconds(chargeAtMs: number, atMs: number): number {
  return Math.round((atMs - chargeAtMs) / 100) / 10;
}
