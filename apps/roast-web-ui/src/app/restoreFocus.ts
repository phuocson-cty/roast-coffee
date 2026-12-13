/** The part of an element the focus restore needs (so it can be tested without a DOM). */
export interface Focusable {
  readonly isConnected: boolean;
  closest(selector: string): unknown;
  focus(): void;
}

const RETRY_MS = 16;
const MAX_TRIES = 12;

/**
 * Puts the focus back on `el` after a dialog closed. When the dialog closes from an answer that arrives later (not from a
 * key or click), React lifts the `inert` it put on the rest of the app a moment after the next timer, and `focus()` on an
 * inert element does nothing: so wait, a few frames at most, until the element is no longer inert.
 */
export function restoreFocus(el: Focusable | null): void {
  if (el === null) return;
  const attempt = (left: number): void => {
    setTimeout(() => {
      if (!el.isConnected) return;
      if (el.closest('[inert]') !== null && left > 0) return attempt(left - 1);
      el.focus();
    }, left === MAX_TRIES ? 0 : RETRY_MS);
  };
  attempt(MAX_TRIES);
}
