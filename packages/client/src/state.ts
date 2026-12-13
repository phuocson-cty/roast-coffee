import { isRoasting, type BatchMeta, type BatchSummary, type Phase, type RoastEvent, type Sample, type SessionState } from '@roast/core';
import { DEFAULT_LOCALE, isLocale, t, type Locale } from '@roast/i18n';
import type { ChannelInfo, DeviceStatus, EmailStatus, LiveSample, ServerMessage, Snapshot } from '@roast/protocol/browser';
import { fmt } from './format.js';

export interface ViewModel {
  connected: boolean;
  reconnecting: boolean;
  connectError: string | null;
  snapshot: Snapshot | null;
  state: SessionState;
  phase: Phase;
  device: DeviceStatus | null;
  batch: BatchMeta | null;
  samples: Sample[];
  events: RoastEvent[];
  preview: LiveSample[];
  overlay: Sample[] | null;
  summary: BatchSummary | null;
  live: LiveSample | null;
  nowT: number | null;
  dtr: number | null;
  clockSynced: boolean;
  setupComplete: boolean;
  email: Snapshot['email'];
  channels: ChannelInfo[];
  warnings: string[];
  defaults: Snapshot['defaults'];
  /** The language of this screen: the phone's own choice, or else the roastery's. */
  locale: Locale;
  /** The language picked on this phone; null: it follows the roastery's (`snapshot.locale`). */
  deviceLocale: Locale | null;
  message: { text: string; kind: 'info' | 'error'; at: number } | null;
}

export type Action =
  | { type: 'snapshot'; snapshot: Snapshot; at: number }
  | { type: 'server'; msg: ServerMessage; at: number }
  | { type: 'disconnected'; at: number }
  | { type: 'reconnecting'; error: string | null; at: number }
  | { type: 'message'; text: string; kind: 'info' | 'error'; at: number }
  | { type: 'deviceLocale'; locale: Locale | null };

/** The preview is the idle trace shown before CHARGE: 30 minutes at 1 Hz. */
const PREVIEW_CAP = 1800;

export const initialView: ViewModel = {
  connected: false,
  reconnecting: false,
  connectError: null,
  snapshot: null,
  state: 'IDLE',
  phase: 'IDLE',
  device: null,
  batch: null,
  samples: [],
  events: [],
  preview: [],
  overlay: null,
  summary: null,
  live: null,
  nowT: null,
  dtr: null,
  clockSynced: false,
  setupComplete: false,
  email: { ready: false, defaultTo: null, queued: 0 },
  channels: [],
  warnings: [],
  defaults: { lot: '', weightKg: 0, species: null },
  locale: DEFAULT_LOCALE,
  deviceLocale: null,
  message: null,
};

/** A page open since before a deploy may be told a language it does not have. */
function screenLocale(device: Locale | null, roastery: string | undefined): Locale {
  return device ?? (isLocale(roastery) ? roastery : DEFAULT_LOCALE);
}

/** `initialView` for a phone with this choice: what it shows before the first snapshot. */
export function viewFor(deviceLocale: Locale | null): ViewModel {
  return { ...initialView, deviceLocale, locale: screenLocale(deviceLocale, undefined) };
}

/** A batch this long (seconds) without a Drop is probably a forgotten Drop. */
const LONG_BATCH_SEC = 1800;

/** Whole minutes the running batch has taken, once that is long enough to warn about; otherwise null. */
export function longBatchMinutes(view: Pick<ViewModel, 'state' | 'nowT'>): number | null {
  return isRoasting(view.state) && view.nowT !== null && view.nowT >= LONG_BATCH_SEC ? Math.floor(view.nowT / 60) : null;
}

function fromSnapshot(v: ViewModel, s: Snapshot, at: number): ViewModel {
  const lastSample = s.samples.at(-1);
  const live: LiveSample | null = lastSample
    ? { at, t: lastSample.t, bt: lastSample.bt, et: lastSample.et, ror: lastSample.ror, ...(lastSample.extra && { extra: lastSample.extra }) }
    : (s.preview.at(-1) ?? null);
  return {
    ...v,
    connected: true,
    reconnecting: false,
    connectError: null,
    snapshot: s,
    state: s.state,
    phase: s.phase,
    device: s.device,
    batch: s.batch,
    samples: s.samples,
    events: s.events,
    preview: s.preview,
    overlay: s.overlay?.samples ?? null,
    summary: s.summary,
    live,
    nowT: lastSample?.t ?? null,
    dtr: null,
    clockSynced: s.clockSynced,
    setupComplete: s.setupComplete,
    email: s.email,
    channels: s.channels,
    warnings: s.warnings,
    defaults: s.defaults,
    locale: screenLocale(v.deviceLocale, s.locale),
  };
}

function eventMessage(locale: Locale, e: RoastEvent): string {
  return t(locale, `event.${e.type}`, { time: fmt.elapsed(e.t), bt: fmt.temp(e.bt), text: e.payload?.text ?? '' });
}

/** The line for a queued mail's progress; `sending` says nothing, the result of the command already did. */
function emailMessage(locale: Locale, s: EmailStatus): { text: string; kind: 'info' | 'error' } | null {
  switch (s.status) {
    case 'sending':
      return null;
    case 'sent':
      return { text: t(locale, 'mail.sent', { batchId: s.batchId, to: s.to }), kind: 'info' };
    case 'retrying':
      return { text: t(locale, 'mail.retrying', { time: fmt.clock(s.nextAt ?? null) }), kind: 'info' };
    case 'failed':
      return { text: t(locale, 'mail.failed', { error: s.error ?? '' }), kind: 'error' };
  }
}

function fromServer(v: ViewModel, msg: ServerMessage, at: number): ViewModel {
  switch (msg.type) {
    case 'snapshot':
      return fromSnapshot(v, msg.snapshot, at);

    case 'tick': {
      const s = msg.sample;
      const common = { live: s, device: msg.device, state: msg.state, phase: msg.phase, dtr: msg.dtr, nowT: s.t };
      if (s.t === null) {
        const preview = [...v.preview, s];
        return { ...v, ...common, preview: preview.length > PREVIEW_CAP ? preview.slice(-PREVIEW_CAP) : preview };
      }
      const last = v.samples.at(-1);
      if (last !== undefined && s.t <= last.t) return { ...v, ...common };
      return { ...v, ...common, samples: [...v.samples, { t: s.t, bt: s.bt, et: s.et, ror: s.ror, ...(s.extra && { extra: s.extra }) }] };
    }

    case 'event': {
      const kept = msg.replaced ? v.events.filter((e) => e.type !== msg.replaced!.type) : v.events;
      return {
        ...v,
        events: [...kept, msg.event],
        message: { text: eventMessage(v.locale, msg.event), kind: 'info', at },
      };
    }

    case 'state':
      return {
        ...v,
        state: msg.state,
        phase: msg.phase,
        batch: msg.batch,
        summary: msg.summary,
        ...(msg.batch === null ? { samples: [], events: [] } : {}),
      };

    case 'email_status': {
      const line = emailMessage(v.locale, msg);
      return line === null ? v : { ...v, message: { ...line, at } };
    }

    default:
      return v;
  }
}

export function appReducer(v: ViewModel, a: Action): ViewModel {
  switch (a.type) {
    case 'snapshot':
      return fromSnapshot(v, a.snapshot, a.at);
    case 'server':
      return fromServer(v, a.msg, a.at);
    case 'disconnected':
      return { ...v, connected: false };
    case 'reconnecting':
      return { ...v, reconnecting: true, connectError: a.error };
    case 'message':
      return { ...v, message: { text: a.text, kind: a.kind, at: a.at } };
    case 'deviceLocale':
      return { ...v, deviceLocale: a.locale, locale: screenLocale(a.locale, v.snapshot?.locale) };
  }
}
