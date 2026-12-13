import { describe, expect, test } from 'vitest';
import { menuScreen, menuShown, pressClosesMenu } from '../src/components/topMenu';

/** Stands in for an element: it contains the nodes given. */
const holds = (...inside: object[]) => ({ contains: (node: unknown) => inside.includes(node as object) });

describe('the phone menu', () => {
  test('it is open only on the screen it was opened on: a change of state or tab shuts it', () => {
    const opened = menuScreen('IDLE', 'roast');
    expect(menuShown(opened, menuScreen('IDLE', 'roast'))).toBe(true);
    for (const state of ['ROASTING', 'DEVELOPMENT', 'SUMMARY'] as const) expect(menuShown(opened, menuScreen(state, 'roast')), state).toBe(false);
    expect(menuShown(opened, menuScreen('IDLE', 'batches'))).toBe(false);
    expect(menuShown(null, menuScreen('IDLE', 'roast'))).toBe(false);
  });

  test('a press outside the menu and its button closes it; a press on either does not', () => {
    const [item, icon, elsewhere] = [{}, {}, {}];
    const menu = holds(item);
    const button = holds(icon);
    expect(pressClosesMenu(elsewhere, menu, button)).toBe(true);
    expect(pressClosesMenu(item, menu, button)).toBe(false);
    expect(pressClosesMenu(icon, menu, button)).toBe(false);
    expect(pressClosesMenu(elsewhere, null, null)).toBe(true);
  });
});
