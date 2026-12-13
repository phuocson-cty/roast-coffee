import type { SessionState } from '@roast/core';

/** What the phone's ☰ menu was opened on. Its buttons change with the state and the tab, so it does not outlive either. */
export function menuScreen(state: SessionState, tab: string): string {
  return `${state}/${tab}`;
}

/** `openedOn` is null while shut; on another screen than the one it was opened on it is shut too, before anything moves. */
export function menuShown(openedOn: string | null, screen: string): boolean {
  return openedOn === screen;
}

interface Holder<N> {
  contains(node: N): boolean;
}

/** A press anywhere but the menu and the button that opens it closes the menu. */
export function pressClosesMenu<N>(target: N, menu: Holder<N> | null, button: Holder<N> | null): boolean {
  return !menu?.contains(target) && !button?.contains(target);
}
