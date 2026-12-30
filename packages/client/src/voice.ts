import type { RoastEvent } from '@roast/core';
import type { ServerMessage } from '@roast/protocol/browser';

/** One sentence to say. `value`: the whole number in it (°C, or minutes for `drop`); null: say it without a number. */
export type VoiceCue =
  | { key: 'on' | 'soon' }
  | { key: 'charge' | 'tp' | 'dry' | 'fc' | 'drop'; value: number | null };

type Said = VoiceCue['key'];
const EVENT_CUES: Partial<Record<RoastEvent['type'], 'charge' | 'tp' | 'dry' | 'fc' | 'drop'>> = {
  CHARGE: 'charge',
  TP: 'tp',
  DRY_END: 'dry',
  FC: 'fc',
  DROP: 'drop',
};

/** News this much late (seconds) is not spoken: a phone that slept gets every message it missed at once. */
const STALE_SEC = 5;
/** Ticks the usual delay is judged by; when a clock is set, the old ones are forgotten after this many. */
const LAG_WINDOW = 30;
/** How long (seconds of the batch) the approach to first crack must hold before it is said, so one noisy reading says nothing. */
const SOON_HOLD_SEC = 5;
/** Minutes to first crack in which "about one minute" is true. */
const SOON_MAX_MIN = 1;
const SOON_MIN_MIN = 0.5;

/**
 * Decides what the screen says aloud, from what roastd sends: each event once per batch, only as it happens, and one early
 * notice of first crack. What a snapshot already holds is never said: it happened before this screen connected.
 * Feed it every message, spoken or not (`handle`), so that switching the voice on mid-batch does not repeat the past.
 */
export class Announcer {
  private said = new Set<Said>();
  private batchId: string | null = null;
  private firstCrackC: number | null = null;
  private soonSince: number | null = null;
  /** Local time minus roastd's, of the latest ticks (ms). Their smallest is the delay-free difference of the two clocks. */
  private lags: number[] = [];
  private lastTickAt: number | null = null;

  /** `now`: this device's clock in ms. */
  handle(msg: ServerMessage, now: number): VoiceCue | null {
    switch (msg.type) {
      case 'snapshot': {
        const s = msg.snapshot;
        this.firstCrackC = s.firstCrackC ?? null;
        this.soonSince = null;
        this.lags = [];
        this.lastTickAt = null;
        const batchId = s.batch?.id ?? null;
        const soonSaid = this.said.has('soon') && batchId === this.batchId;
        this.batchId = batchId;
        this.said = new Set(s.events.flatMap((e) => EVENT_CUES[e.type] ?? []));
        // Not an event, so the snapshot does not tell: a snapshot in the middle of a batch must not bring the notice again.
        if (soonSaid) this.said.add('soon');
        return null;
      }
      case 'state':
        if (msg.batch) this.batchId = msg.batch.id;
        return null;
      case 'event': {
        const key = EVENT_CUES[msg.event.type];
        if (key === undefined) return null;
        if (key === 'charge') {
          this.said.clear();
          this.soonSince = null;
        }
        if (this.said.has(key)) return null;
        this.said.add(key);
        if (this.isLate(now)) return null;
        return { key, value: key === 'drop' ? wholeMinutes(msg.event.t) : msg.event.bt === null ? null : Math.round(msg.event.bt) };
      }
      case 'tick': {
        this.lastTickAt = msg.sample.at;
        this.lags.push(now - msg.sample.at);
        if (this.lags.length > LAG_WINDOW) this.lags.shift();
        return this.firstCrackNear(msg.sample) && !this.isLate(now) ? { key: 'soon' } : null;
      }
      default:
        return null;
    }
  }

  private isLate(now: number): boolean {
    if (this.lastTickAt === null) return false;
    return now - this.lastTickAt - Math.min(...this.lags) > STALE_SEC * 1000;
  }

  /** True once per batch: at this rate of rise the beans reach the first crack temperature in about a minute. */
  private firstCrackNear({ t, bt, ror }: { t: number | null; bt: number | null; ror: number | null }): boolean {
    if (t === null || this.said.has('soon') || !this.said.has('dry') || this.said.has('fc') || this.said.has('drop')) return false;
    const minutes = this.firstCrackC !== null && bt !== null && ror !== null && ror > 0 ? (this.firstCrackC - bt) / ror : null;
    if (minutes === null || minutes > SOON_MAX_MIN || minutes < SOON_MIN_MIN) {
      this.soonSince = null;
      return false;
    }
    this.soonSince ??= t;
    if (t - this.soonSince < SOON_HOLD_SEC) return false;
    this.said.add('soon');
    return true;
  }
}

/** Seconds as whole minutes, at least one; null for a batch that never got going. */
function wholeMinutes(sec: number): number | null {
  return sec < 30 ? null : Math.round(sec / 60);
}

/**
 * The clips of a voice pack that make up a sentence, in order. A pack has no clip for a number outside its range: the
 * sentence is then said without the number.
 */
export function clipsFor(cue: VoiceCue, has: (clip: string) => boolean): string[] {
  const value = 'value' in cue ? cue.value : null;
  const degrees = value === null ? null : `degrees:${value}`;
  const number = degrees !== null && has(degrees) ? [degrees] : [];
  switch (cue.key) {
    case 'charge':
      return number.length > 0 ? ['charge', 'charge_at', ...number] : ['charge'];
    case 'tp':
    case 'fc':
      return [cue.key, ...number];
    case 'dry':
      return ['dry', ...number, 'maillard'];
    case 'drop':
      return has(`total:${value}`) ? ['drop', `total:${value}`] : ['drop'];
    default:
      return [cue.key];
  }
}
