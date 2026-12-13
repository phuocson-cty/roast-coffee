const MISSING = '—';

const finite = (v: number | null): v is number => v !== null && Number.isFinite(v);

export const fmt = {
  temp(v: number | null): string {
    return finite(v) ? `${v.toFixed(1)}°C` : MISSING;
  },

  /** Signed, one decimal; a value that rounds to zero shows as +0.0. */
  ror(v: number | null): string {
    if (!finite(v)) return MISSING;
    const s = v.toFixed(1);
    return `${Number(s) === 0 || v > 0 ? '+' : ''}${Number(s) === 0 ? '0.0' : s}°C/m`;
  },

  /** MM:SS. Minutes are not capped at 99. */
  elapsed(t: number | null): string {
    if (!finite(t)) return '--:--';
    const total = Math.floor(Math.abs(t));
    const mm = String(Math.floor(total / 60)).padStart(2, '0');
    const ss = String(total % 60).padStart(2, '0');
    return `${t < 0 && total > 0 ? '-' : ''}${mm}:${ss}`;
  },

  /** HH:MM on a 24-hour clock in the local time zone, zero-padded. */
  clock(epochMs: number | null): string {
    if (!finite(epochMs)) return '--:--';
    const d = new Date(epochMs);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },

  dtr(pct: number | null): string {
    return finite(pct) ? `${pct.toFixed(1)}%` : MISSING;
  },

  kg(v: number | null): string {
    return finite(v) ? `${v.toFixed(1)} kg` : MISSING;
  },
};
