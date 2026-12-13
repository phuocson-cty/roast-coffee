import { describe, expect, it } from 'vitest';
import type { EventType, RoastEvent, SessionState } from '@roast/core';
import { MARK_SLOTS, pillsFor, secondaryFor, type PillId } from '../src/pills.js';

function ev(type: EventType, t = 10): RoastEvent {
  return { type, t, bt: 100, et: 200, source: 'auto' };
}

const SLOTS: PillId[] = ['start', 'tp', 'dry', 'fc', 'sc', 'drop'];

/** state, events already made, the slots that are enabled, the next expected slot. */
const cases: Array<[string, SessionState, EventType[], PillId[], number]> = [
  ['IDLE', 'IDLE', [], ['start'], 0],
  ['ROASTING, no marks', 'ROASTING', ['CHARGE'], ['tp', 'dry', 'drop'], 1],
  ['ROASTING, TP', 'ROASTING', ['CHARGE', 'TP'], ['dry', 'fc', 'drop'], 3],
  ['ROASTING, TP and DRY_END', 'ROASTING', ['CHARGE', 'TP', 'DRY_END'], ['fc', 'drop'], 3],
  ['ROASTING, DRY_END without TP', 'ROASTING', ['CHARGE', 'DRY_END'], ['tp', 'fc', 'drop'], 1],
  ['DEVELOPMENT', 'DEVELOPMENT', ['CHARGE', 'TP', 'FC'], ['sc', 'drop'], 5],
  ['DEVELOPMENT with SC', 'DEVELOPMENT', ['CHARGE', 'TP', 'FC', 'SC'], ['drop'], 5],
  ['SUMMARY', 'SUMMARY', ['CHARGE', 'TP', 'FC', 'DROP'], ['start'], 0],
];

describe('pillsFor', () => {
  it('MARK_SLOTS is the six slots in order', () => {
    expect([...MARK_SLOTS]).toEqual(SLOTS);
  });

  it.each(cases)('every state returns the six slots in the same order: %s', (_name, state, types) => {
    const { pills } = pillsFor({ state, events: types.map((t) => ev(t)) });
    expect(pills.map((p) => p.id)).toEqual(SLOTS);
  });

  it.each(cases)('enabled flags per state: %s', (_name, state, types, enabled) => {
    const { pills } = pillsFor({ state, events: types.map((t) => ev(t)) });
    expect(pills.filter((p) => p.enabled).map((p) => p.id)).toEqual(SLOTS.filter((id) => enabled.includes(id)));
  });

  it.each(cases)('defaultIndex is the next expected slot: %s', (_name, state, types, _enabled, defaultIndex) => {
    expect(pillsFor({ state, events: types.map((t) => ev(t)) }).defaultIndex).toBe(defaultIndex);
  });

  it('the next expected slot is always enabled', () => {
    for (const [, state, types] of cases) {
      const { pills, defaultIndex } = pillsFor({ state, events: types.map((t) => ev(t)) });
      expect(pills[defaultIndex]?.enabled).toBe(true);
    }
  });

  it('a mark already made is done and carries its time', () => {
    const { pills } = pillsFor({ state: 'ROASTING', events: [ev('CHARGE', 0), ev('TP', 134.6)] });
    const tp = pills.find((p) => p.id === 'tp');
    expect(tp).toMatchObject({ done: true, at: 134.6, enabled: false });
    const dry = pills.find((p) => p.id === 'dry');
    expect(dry).toMatchObject({ done: false, at: null });
  });

  it('Charge is done while roasting, and a Drop made shows its time in the summary', () => {
    const roasting = pillsFor({ state: 'ROASTING', events: [ev('CHARGE', 0)] }).pills;
    expect(roasting[0]).toMatchObject({ id: 'start', done: true, at: 0, enabled: false });
    const summary = pillsFor({ state: 'SUMMARY', events: [ev('CHARGE', 0), ev('DROP', 540)] }).pills;
    expect(summary[0]).toMatchObject({ id: 'start', done: false, enabled: true });
    expect(summary[5]).toMatchObject({ id: 'drop', done: true, at: 540, enabled: false });
  });

  it('drop confirms and nothing else in the six does', () => {
    const all = cases.flatMap(([, state, types]) => pillsFor({ state, events: types.map((t) => ev(t)) }).pills);
    expect(new Set(all.filter((p) => p.confirm).map((p) => p.id))).toEqual(new Set(['drop']));
  });

  it('emailReady changes nothing in the six', () => {
    for (const [, state, types] of cases) {
      const events = types.map((t) => ev(t));
      expect(pillsFor({ state, events, emailReady: true })).toEqual(pillsFor({ state, events }));
    }
  });
});

describe('secondaryFor', () => {
  it('lists the secondary buttons of each state', () => {
    expect(secondaryFor({ state: 'IDLE' })).toEqual(['overlay_load', 'past']);
    expect(secondaryFor({ state: 'SUMMARY' })).toEqual(['overlay_set', 'past']);
    expect(secondaryFor({ state: 'SUMMARY', emailReady: false })).toEqual(['overlay_set', 'past']);
  });

  it('secondaryFor lists abort alone while roasting (Gas/Air and Note are panels, not buttons)', () => {
    expect(secondaryFor({ state: 'ROASTING' })).toEqual(['abort']);
    expect(secondaryFor({ state: 'DEVELOPMENT' })).toEqual(['abort']);
  });

  it('email leads the summary list when ready, and appears nowhere else', () => {
    expect(secondaryFor({ state: 'SUMMARY', emailReady: true })).toEqual(['email', 'overlay_set', 'past']);
    for (const state of ['IDLE', 'ROASTING', 'DEVELOPMENT'] as const) {
      expect(secondaryFor({ state, emailReady: true })).not.toContain('email');
    }
  });

});
