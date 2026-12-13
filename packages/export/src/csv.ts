import type { EventType } from '@roast/core';
import type { BatchData } from '@roast/protocol';

const EOL = '\r\n';
const SEP = '\t';

/** Event type -> the label Artisan reads in the Event column. */
const LABELS: Partial<Record<EventType, string>> = {
  CHARGE: 'CHARGE',
  TP: 'TP',
  DRY_END: 'DRY End',
  FC: 'FCs',
  SC: 'SCs',
  DROP: 'DROP',
};

const roundHalfUp = (x: number): number => Math.floor(x + 0.5);

/** mm:ss, seconds rounded half up; minutes are not capped at 99. */
function mmss(seconds: number): string {
  const total = roundHalfUp(seconds);
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function localParts(epochMs: number, timeZone: string): { date: string; time: string } {
  const parts: Record<string, string> = {};
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  for (const p of fmt.formatToParts(new Date(epochMs))) parts[p.type] = p.value;
  return { date: `${parts.day}.${parts.month}.${parts.year}`, time: `${parts.hour}:${parts.minute}` };
}

const reading = (v: number | null): string => (v === null ? '-1' : v.toFixed(1));

interface Row {
  sec: number;
  et: number | null;
  bt: number | null;
  label: string;
}

/**
 * Artisan-importable CSV (tab-delimited, CRLF). Times are measured from the first sample (the recording start);
 * a batch with no CHARGE event is charged at t = 0.
 *
 * Rows come first, one per whole second. Each event then goes on the first free row whose second is at or after the
 * event's rounded second (the last row when the event is past the end). An event with no free row left is dropped.
 * The header event times are the Time1 of the rows that carry the labels, so header and rows always agree.
 */
export function artisanCsv(b: BatchData, timeZone: string): string {
  const startT = b.samples[0]?.t ?? 0;
  const { date, time } = localParts(b.meta.chargeAt + startT * 1000, timeZone);

  const data: Row[] = [];
  let lastSec = -1;
  for (const s of b.samples) {
    const sec = Math.floor(s.t - startT + 1e-9);
    if (sec <= lastSec) continue; // one row per whole second, strictly increasing
    lastSec = sec;
    data.push({ sec, et: s.et, bt: s.bt, label: '' });
  }

  // A batch without a CHARGE event is charged at t = 0.
  const events = b.events.some((e) => e.type === 'CHARGE') ? b.events : [{ type: 'CHARGE' as const, t: 0 }, ...b.events];
  const chargeEvent = events.find((e) => e.type === 'CHARGE')!;
  const chargeOffset = chargeEvent.t - startT;
  const chargeSec = roundHalfUp(chargeOffset);

  // Time1 of the row that carries the first event of each type; undefined when it has none.
  const placed = new Map<EventType, string>();
  const raw = new Map<EventType, string>(); // used when there are no rows to place events on
  for (const e of events) {
    const label = LABELS[e.type];
    if (label === undefined) continue;
    if (!raw.has(e.type)) raw.set(e.type, mmss(e.t - startT));
    if (data.length === 0) continue;
    const target = roundHalfUp(e.t - startT);
    let idx = data.findIndex((r) => r.sec >= target);
    if (idx === -1) idx = data.length - 1;
    while (idx < data.length && data[idx]!.label !== '') idx++;
    if (idx === data.length) continue; // no free row left: dropped
    data[idx]!.label = label;
    if (!placed.has(e.type)) placed.set(e.type, mmss(data[idx]!.sec));
  }
  const at = (type: EventType): string => (data.length === 0 ? raw.get(type) : placed.get(type)) ?? '';

  const out: string[] = [
    [
      `Date:${date}`, 'Unit:C', `CHARGE:${at('CHARGE')}`, `TP:${at('TP')}`, `DRYe:${at('DRY_END')}`,
      `FCs:${at('FC')}`, 'FCe:', `SCs:${at('SC')}`, 'SCe:', `DROP:${at('DROP')}`, 'COOL:', `Time:${time}`,
    ].join(SEP),
    ['Time1', 'Time2', 'ET', 'BT', 'Event'].join(SEP),
  ];
  for (const r of data) {
    const time2 = r.sec < chargeSec ? '' : mmss(r.sec - chargeSec);
    out.push([mmss(r.sec), time2, reading(r.et), reading(r.bt), r.label].join(SEP));
  }
  return out.join(EOL) + EOL;
}
