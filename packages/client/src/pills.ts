import type { EventType, RoastEvent, SessionState } from '@roast/core';

export type PillId =
  | 'start' | 'tp' | 'dry' | 'fc' | 'sc' | 'drop' | 'abort'
  | 'overlay_set' | 'overlay_load' | 'past' | 'email';

export interface Pill {
  id: PillId;
  confirm: boolean;
  /** The button can be pressed now. A disabled slot stays on screen, dimmed, in the same place. */
  enabled: boolean;
  /** The mark was already made on this batch. */
  done: boolean;
  /** Seconds (batch time) of the mark, for a mark already made. */
  at: number | null;
}

/** The six mark buttons, always in this order and in the same place on screen. */
export const MARK_SLOTS: readonly PillId[] = ['start', 'tp', 'dry', 'fc', 'sc', 'drop'];

const SLOT_EVENT: Partial<Record<PillId, EventType>> = {
  start: 'CHARGE',
  tp: 'TP',
  dry: 'DRY_END',
  fc: 'FC',
  sc: 'SC',
  drop: 'DROP',
};

const SLOT_INDEX: Record<'start' | 'tp' | 'fc' | 'drop', number> = {
  start: MARK_SLOTS.indexOf('start'),
  tp: MARK_SLOTS.indexOf('tp'),
  fc: MARK_SLOTS.indexOf('fc'),
  drop: MARK_SLOTS.indexOf('drop'),
};

function enabledSlot(id: PillId, state: SessionState, has: (type: EventType) => boolean): boolean {
  switch (id) {
    case 'start':
      return state === 'IDLE' || state === 'SUMMARY';
    case 'tp':
      return state === 'ROASTING' && !has('TP');
    case 'dry':
      return state === 'ROASTING' && !has('DRY_END');
    case 'fc':
      return state === 'ROASTING' && !has('FC') && (has('TP') || has('DRY_END'));
    case 'sc':
      return state === 'DEVELOPMENT' && !has('SC');
    case 'drop':
      return state === 'ROASTING' || state === 'DEVELOPMENT';
    default:
      return false;
  }
}

/** The slot the operator is expected to press next. */
function nextExpected(state: SessionState, has: (type: EventType) => boolean): number {
  switch (state) {
    case 'IDLE':
    case 'SUMMARY':
      return SLOT_INDEX.start;
    case 'ROASTING':
      return has('TP') && enabledSlot('fc', state, has) ? SLOT_INDEX.fc : SLOT_INDEX.tp;
    case 'DEVELOPMENT':
      return SLOT_INDEX.drop;
  }
}

/**
 * The six mark buttons, always in the same order, each enabled or not, plus the slot expected next (Enter and the accent
 * fill go there). Nothing moves between states: only the flags change.
 */
export function pillsFor(v: { state: SessionState; events: RoastEvent[]; emailReady?: boolean }): { pills: Pill[]; defaultIndex: number } {
  const has = (type: EventType): boolean => v.events.some((e) => e.type === type);
  const pills = MARK_SLOTS.map((id): Pill => {
    const enabled = enabledSlot(id, v.state, has);
    const type = SLOT_EVENT[id];
    const event = type ? v.events.find((e) => e.type === type) : undefined;
    // Charge is "done" only while its batch roasts; on the summary it is the button for the next batch.
    const done = event !== undefined && !(id === 'start' && enabled);
    return { id, confirm: id === 'drop', enabled, done, at: done && event ? event.t : null };
  });
  return { pills, defaultIndex: nextExpected(v.state, has) };
}

/** The buttons that are not marks (the web puts them in its top bar). `email` leads the summary's list once email is set up. */
export function secondaryFor(v: { state: SessionState; emailReady?: boolean }): PillId[] {
  switch (v.state) {
    case 'IDLE':
      return ['overlay_load', 'past'];
    case 'ROASTING':
    case 'DEVELOPMENT':
      // The note is a box in the dock, not a button: it logs with no dialog.
      return ['abort'];
    case 'SUMMARY':
      return v.emailReady ? ['email', 'overlay_set', 'past'] : ['overlay_set', 'past'];
  }
}
