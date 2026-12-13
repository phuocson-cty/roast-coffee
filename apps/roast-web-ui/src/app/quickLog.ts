import type { Result } from '@roast/core';
import { t, type Locale } from '@roast/i18n';
import { clipText } from '@roast/client';
import { NOTE_MAX, type Command } from '@roast/protocol/browser';
import { errorText } from './errorText';
import type { SendFn } from './gateSend';

/** The `note` command for what the operator typed: trimmed and clipped; null for an empty note. */
export function noteCommand(text: string): Command | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : { cmd: 'note', text: clipText(trimmed, NOTE_MAX) };
}

export interface QuickDeps {
  send: SendFn;
  notify(text: string, kind: 'info' | 'error'): void;
  /** No live link to roastd (socket down, or the bridge cannot reach it). */
  offline: boolean;
  locale: Locale;
}

/**
 * One command with no dialog (a note): sent at once, and a failure is a toast with the words the screen
 * uses elsewhere. Success says nothing: the new mark shows in the log and on the chart. Never throws.
 */
export async function quickSend(deps: QuickDeps, cmd: Command): Promise<boolean> {
  if (deps.offline) {
    deps.notify(t(deps.locale, 'flow.notConnected'), 'error');
    return false;
  }
  let result: Result<unknown>;
  try {
    result = await deps.send(cmd);
  } catch (err) {
    deps.notify(err instanceof Error ? err.message : String(err), 'error');
    return false;
  }
  if (!result.ok) {
    deps.notify(errorText(deps.locale, result), 'error');
    return false;
  }
  return true;
}
