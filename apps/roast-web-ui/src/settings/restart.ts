import type { MessageKey } from '@roast/i18n';
import { isRoasting, type SessionState } from '@roast/core';

export type RestartNotice = 'saved' | 'restarting' | 'afterRoast';

/**
 * What to tell the operator after a save. roastd restarts at its next idle or summary moment, never in the middle of a
 * roast, so a restart that is needed while one is running waits for it to end.
 */
export function restartNotice(result: { restartRequired: boolean }, state: SessionState): RestartNotice {
  if (!result.restartRequired) return 'saved';
  return isRoasting(state) ? 'afterRoast' : 'restarting';
}

const KEY: Record<RestartNotice, MessageKey> = {
  saved: 'onb.saved',
  restarting: 'onb.restarting',
  afterRoast: 'onb.restartAfterRoast',
};

export const restartNoticeKey = (notice: RestartNotice): MessageKey => KEY[notice];

/**
 * The "saved, not applied yet" note under Save. It is raised by a save that needs a restart and ends when the link went down
 * (roastd restarted) and came back, or when a later save needs no restart. roastd pushes a snapshot after every save, so a
 * snapshot alone proves nothing: the note waits for an offline moment first, and ignores the link while a roast runs.
 * (A page reload loses the note: it lives in the page.)
 */
export type RestartNote = { sawOffline: boolean } | null;

export const noteAfterSave = (result: { restartRequired: boolean }): RestartNote => (result.restartRequired ? { sawOffline: false } : null);

export function noteOnLink(note: RestartNote, offline: boolean, roastRunning = false): RestartNote {
  if (note === null) return null;
  // The engine restarts only after the roast ends: a blip of the link during it says nothing.
  if (roastRunning) return note;
  if (offline) return note.sawOffline ? note : { sawOffline: true };
  return note.sawOffline ? null : note;
}
