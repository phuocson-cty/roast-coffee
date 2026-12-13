import { useEffect, useRef } from 'react';
import { resolveKey, type Intent, type KeyInfo, type Mode } from '@roast/client';

/** Set on the last-batch strip's edit panel and on the top bar's ☰ menu while open: whichever it is then owns Esc and x. */
export const EDIT_PANEL_ATTR = 'data-owns-escape';

export interface HotkeyOptions {
  enabled: boolean;
  /** The flow mode now; read at each keypress. */
  mode: Mode;
  /** The Details (summary) screen is open: it has no mark bar, so no key presses a mark. */
  detailsOpen?: boolean;
  onIntent(i: Intent): void;
}

/** What `resolveKey` reads of a browser key event. Arrows and Tab stay with the browser. */
function keyInfo(e: KeyboardEvent): { input: string; key: KeyInfo } {
  return {
    input: e.key.length === 1 ? e.key : '',
    key: { return: e.key === 'Enter', escape: e.key === 'Escape', ctrl: e.ctrlKey },
  };
}

/** While the edit panel is open, Esc and x (the cancel intent) are the panel's, not the roast screen's (they would dismiss the summary). */
export function blockedByEditPanel(intent: Intent, panelOpen: boolean): boolean {
  return panelOpen && intent.kind === 'cancel';
}

/** On the Details screen only x and Esc (the cancel intent) still work: Enter, the digits and t d f s press no mark. */
export function blockedOnDetails(intent: Intent, detailsOpen: boolean): boolean {
  return detailsOpen && intent.kind !== 'cancel';
}

/** The open edit panel closes on a plain Esc that nobody has used yet, wherever focus is (focus on BODY included). */
export function closesEditPanel(e: { key: string; defaultPrevented: boolean; repeat: boolean }): boolean {
  return e.key === 'Escape' && !e.defaultPrevented && !e.repeat;
}

function inField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** Whether this press is the roast screen's own Esc or x, which dismisses the summary. A field keeps its keys to itself. */
export function isDismissPress(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey || inField(e.target)) return false;
  const { input, key } = keyInfo(e);
  return resolveKey(input, key, 'main').kind === 'cancel';
}

/** What takes Esc for itself while it is on screen: a dialog, the strip's edit panel, the open top-bar menu. */
export const ESCAPE_OWNERS = `[role="dialog"], [${EDIT_PANEL_ATTR}]`;

/**
 * Whether this press dismisses the summary, for the forms that must tell the operator's own dismissal from a Charge taking
 * them away. With an owner of Esc on screen it dismisses nothing. `defaultPrevented` is not looked at: the roast screen's
 * own handler, which runs first, sets it on the very press that dismisses.
 */
export function countsAsDismiss(e: KeyboardEvent, ownerOpen: boolean): boolean {
  return !ownerOpen && isDismissPress(e);
}

/** Keyboard shortcuts (t d f s, Enter, x, Esc, 1-6) through `resolveKey`. Events inside a field are left alone. */
export function useHotkeys(opts: HotkeyOptions): void {
  const latest = useRef(opts);
  latest.current = opts;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const { enabled, mode, detailsOpen = false, onIntent } = latest.current;
      if (!enabled || e.defaultPrevented || e.repeat || e.altKey || e.metaKey || inField(e.target)) return;
      if (e.ctrlKey) return; // browser shortcuts (copy, reload) are not ours
      const { input, key } = keyInfo(e);
      const intent = resolveKey(input, key, mode);
      if (intent.kind === 'none') return;
      if (blockedByEditPanel(intent, document.querySelector(`[${EDIT_PANEL_ATTR}]`) !== null)) return;
      // Before preventDefault: Enter on a focused button of that screen still clicks it.
      if (blockedOnDetails(intent, detailsOpen)) return;
      // Enter on a focused button would also click it.
      e.preventDefault();
      onIntent(intent);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
