import { describe, expect, it } from 'vitest';
import type { BatchMeta, RoastEvent, SessionState } from '@roast/core';
import { clientMessageSchema, type Command } from '@roast/protocol';
import { initialFlow, flowStep, type Effect, type FlowInput, type FlowState } from '../src/flow.js';
import { MARK_SLOTS, pillsFor, type PillId } from '../src/pills.js';
import { resolveKey, type Intent } from '../src/keys.js';

const BATCH: BatchMeta = {
  id: 'b-42',
  lot: 'Lot A',
  weightKg: 12,
  roastedKg: null,
  operator: 'An',
  profileId: 'p',
  chargeAt: 0,
  endedAt: null,
  status: 'roasting',
};

type Ctx = Parameters<typeof flowStep>[2];

const NO_EMAIL: Ctx['view']['email'] = { ready: false, defaultTo: null, queued: 0 };

function ctx(state: SessionState = 'IDLE', batch: BatchMeta | null = null): Ctx {
  return { view: { state, batch, defaults: { lot: 'Lot 7', weightKg: 12.5, species: null }, clockSynced: true, summary: null, email: NO_EMAIL } };
}

function ev(type: RoastEvent['type']): RoastEvent {
  return { type, t: 10, bt: 100, et: 200, source: 'auto' };
}

function pillsOf(state: SessionState, ...types: RoastEvent['type'][]) {
  return pillsFor({ state, events: types.map(ev) });
}

const IDLE_PILLS = pillsOf('IDLE');
const BEFORE_TP = pillsOf('ROASTING', 'CHARGE');
const BEFORE_FC = pillsOf('ROASTING', 'CHARGE', 'TP');
const DEVELOPMENT = pillsOf('DEVELOPMENT', 'CHARGE', 'TP', 'FC');
const SUMMARY = pillsOf('SUMMARY', 'CHARGE', 'TP', 'FC', 'DROP');

interface Run {
  state: FlowState;
  effects: Effect[];
  step: (input: FlowInput, c?: Ctx) => Effect[];
}

/** Threads a flow through inputs; `effects` accumulates everything emitted so far. */
function runner(initial: FlowState = initialFlow(), defaultCtx: Ctx = ctx()): Run {
  const run: Run = {
    state: initial,
    effects: [],
    step(input, c = defaultCtx) {
      const out = flowStep(run.state, input, c);
      run.state = out.state;
      run.effects.push(...out.effects);
      return out.effects;
    },
  };
  return run;
}

const intent = (i: Intent, now: number): FlowInput => ({ type: 'intent', intent: i, now });
const ENTER = (now: number): FlowInput => intent({ kind: 'runDefault' }, now);
const CONFIRM = (now: number): FlowInput => intent({ kind: 'confirm' }, now);
const pills = (p: ReturnType<typeof pillsOf>, now: number): FlowInput => ({ type: 'pills', pills: p.pills, defaultIndex: p.defaultIndex, now });
const submit = (value: string, now = 0): FlowInput => ({ type: 'promptSubmit', value, now });

function sends(effects: Effect[]): Command[] {
  return effects.flatMap((e) => (e.kind === 'send' ? [e.cmd] : []));
}

function expectValid(cmd: Command): void {
  const r = clientMessageSchema.safeParse({ type: 'cmd', id: '1', body: cmd });
  expect(r.success, JSON.stringify(cmd)).toBe(true);
}

/** A flow whose pills were set long ago, so the 400 ms default guard is open. */
function settled(p: ReturnType<typeof pillsOf>, c?: Ctx): Run {
  const r = runner(initialFlow(), c);
  r.step(pills(p, 0));
  return r;
}

const HELD: Effect = { kind: 'message', key: 'flow.chargeHeld', error: false };

describe('flowStep', () => {
  it('pressing Charge sends start_batch with the defaults and opens no prompt', () => {
    const r = settled(IDLE_PILLS);
    const out = r.step(ENTER(1000));
    expect(out).toEqual([{ kind: 'send', cmd: { cmd: 'start_batch', lot: 'Lot 7', weightKg: 12.5 } }]);
    expectValid(sends(out)[0]!);
    expect(r.state.mode).toBe('main');
    expect(r.state.prompt).toBeNull();
    expect(r.state.inFlight).toBe(true);
    r.step({ type: 'result', ok: true, now: 1100 });
    expect(r.state.inFlight).toBe(false);
    expect(r.state.mode).toBe('main');
  });

  it('Charge sends the species when the defaults have one, and not otherwise', () => {
    const withSpecies: Ctx = { view: { ...ctx().view, defaults: { lot: 'Cau Dat', weightKg: 15, species: 'robusta' } } };
    const out = settled(IDLE_PILLS, withSpecies).step(ENTER(1000));
    expect(out).toEqual([{ kind: 'send', cmd: { cmd: 'start_batch', lot: 'Cau Dat', weightKg: 15, species: 'robusta' } }]);
    expectValid(sends(out)[0]!);
    expect(sends(settled(IDLE_PILLS).step(ENTER(1000)))[0]).not.toHaveProperty('species');
  });

  it("a blank detail charges with the server's default lot", () => {
    // draftToDefaults puts the server's lot into a blank detail; the flow sends what it is given, trimmed and clipped.
    const padded: Ctx = { view: { ...ctx().view, defaults: { lot: '  Batch-9  ', weightKg: 12, species: null } } };
    expect(sends(settled(IDLE_PILLS, padded).step(ENTER(1000)))).toEqual([{ cmd: 'start_batch', lot: 'Batch-9', weightKg: 12 }]);
    const long: Ctx = { view: { ...ctx().view, defaults: { lot: 'L'.repeat(100), weightKg: 12, species: null } } };
    expect(sends(settled(IDLE_PILLS, long).step(ENTER(1000)))).toEqual([{ cmd: 'start_batch', lot: 'L'.repeat(80), weightKg: 12 }]);
  });

  it('a weight outside 0.1 to 100 sends nothing and reports prompt.invalidNumber', () => {
    for (const weightKg of [0, 0.09, 100.1, 250, Number.NaN, -3]) {
      const bad: Ctx = { view: { ...ctx().view, defaults: { lot: 'Lot 7', weightKg, species: null } } };
      const r = settled(IDLE_PILLS, bad);
      expect(r.step(ENTER(1000)), String(weightKg)).toEqual([{ kind: 'message', key: 'prompt.invalidNumber', error: true }]);
      expect(r.state.inFlight).toBe(false);
      expect(r.state.mode).toBe('main');
    }
    for (const weightKg of [0.1, 100]) {
      const edge: Ctx = { view: { ...ctx().view, defaults: { lot: 'Lot 7', weightKg, species: null } } };
      expect(sends(settled(IDLE_PILLS, edge).step(ENTER(1000))), String(weightKg)).toHaveLength(1);
    }
  });

  it('Enter in SUMMARY is Charge and sends the next batch', () => {
    const r = settled(SUMMARY, ctx('SUMMARY', BATCH));
    expect(sends(r.step(ENTER(1000)))).toEqual([{ cmd: 'start_batch', lot: 'Lot 7', weightKg: 12.5 }]);
  });

  describe('the Charge guard', () => {
    it('a Charge press within 2000 ms after the state changed to SUMMARY is ignored', () => {
      const r = settled(BEFORE_FC, ctx('ROASTING', BATCH));
      r.step(pills(SUMMARY, 5000), ctx('SUMMARY', BATCH)); // Drop: the screen is on the summary now
      const press = (now: number) => r.step(intent({ kind: 'hotkey', pill: 'start' }, now), ctx('SUMMARY', BATCH));
      expect(press(5500)).toEqual([HELD]); // says why, and sends nothing
      expect(press(6999)).toEqual([HELD]);
      expect(r.state.inFlight).toBe(false);
      expect(sends(press(7000))).toEqual([{ cmd: 'start_batch', lot: 'Lot 7', weightKg: 12.5 }]);
    });

    it('Enter, a digit and a button are held the same way', () => {
      for (const press of [ENTER(6500), intent({ kind: 'run', index: 0 }, 6500), intent({ kind: 'hotkey', pill: 'start' }, 6500)]) {
        const r = settled(BEFORE_FC, ctx('ROASTING', BATCH));
        r.step(pills(SUMMARY, 5000), ctx('SUMMARY', BATCH));
        expect(r.step(press, ctx('SUMMARY', BATCH))).toEqual([HELD]);
      }
    });

    it('the Enter that confirmed Drop cannot Charge', () => {
      const r = settled(DEVELOPMENT, ctx('DEVELOPMENT', BATCH));
      r.step(ENTER(1000), ctx('DEVELOPMENT', BATCH)); // arms Drop
      expect(sends(r.step(CONFIRM(1500), ctx('DEVELOPMENT', BATCH)))).toEqual([{ cmd: 'drop' }]);
      r.step(pills(SUMMARY, 1600), ctx('SUMMARY', BATCH));
      r.step({ type: 'result', ok: true, now: 1610 }, ctx('SUMMARY', BATCH));
      expect(r.step(ENTER(1700), ctx('SUMMARY', BATCH))).toEqual([]);
      expect(r.step(ENTER(2400), ctx('SUMMARY', BATCH))).toEqual([HELD]);
      expect(sends(r.step(ENTER(3700), ctx('SUMMARY', BATCH)))).toHaveLength(1);
    });

    it('an Abort or a dismissed summary also holds Charge for 2000 ms', () => {
      const r = settled(BEFORE_TP, ctx('ROASTING', BATCH));
      r.step(pills(IDLE_PILLS, 4000), ctx('IDLE'));
      expect(r.step(intent({ kind: 'hotkey', pill: 'start' }, 5000), ctx('IDLE'))).toEqual([HELD]);
      expect(sends(r.step(intent({ kind: 'hotkey', pill: 'start' }, 6000), ctx('IDLE')))).toHaveLength(1);
    });

    it('the first state the screen sees is not a change: Charge works at once', () => {
      const r = settled(IDLE_PILLS);
      expect(sends(r.step(intent({ kind: 'hotkey', pill: 'start' }, 100)))).toHaveLength(1);
    });

    it('the 400 ms guard for the marks stays', () => {
      const r = settled(BEFORE_TP, ctx('ROASTING', BATCH));
      r.step(pills(BEFORE_FC, 5000), ctx('ROASTING', BATCH));
      expect(r.step(ENTER(5399), ctx('ROASTING', BATCH))).toEqual([]);
      expect(sends(r.step(ENTER(5400), ctx('ROASTING', BATCH)))).toEqual([{ cmd: 'mark', event: 'FC' }]);
    });
  });

  it('a second press while the first is in flight sends once', () => {
    const r = settled(IDLE_PILLS);
    expect(sends(r.step(intent({ kind: 'hotkey', pill: 'start' }, 1000)))).toHaveLength(1);
    expect(r.step(intent({ kind: 'hotkey', pill: 'start' }, 1100))).toEqual([]);
    expect(r.step(ENTER(1200))).toEqual([]);
    expect(r.step(intent({ kind: 'run', index: 0 }, 1300))).toEqual([]);
    expect(sends(r.effects)).toHaveLength(1);
    // The answer frees it (a failure included), and the next press sends again.
    r.step({ type: 'result', ok: false, now: 1400 });
    expect(r.state.inFlight).toBe(false);
    expect(sends(r.step(intent({ kind: 'hotkey', pill: 'start' }, 1500)))).toHaveLength(1);
  });

  it('a quick second Enter after TP does not mark FC', () => {
    const r = settled(BEFORE_TP);
    const first = r.step(ENTER(500));
    expect(first).toEqual([{ kind: 'send', cmd: { cmd: 'mark', event: 'TP' } }]);
    expectValid(sends(first)[0]!);
    r.step({ type: 'result', ok: true, now: 600 });
    r.step(pills(BEFORE_FC, 1000));
    expect(r.state.defaultId).toBe('fc');
    expect(r.step(ENTER(1100))).toEqual([]);
    expect(r.step(ENTER(1500))).toEqual([{ kind: 'send', cmd: { cmd: 'mark', event: 'FC' } }]);
  });

  it('a quick second Enter after FC neither arms nor drops', () => {
    const r = settled(BEFORE_FC);
    r.step(ENTER(500));
    r.step({ type: 'result', ok: true, now: 600 });
    r.step(pills(DEVELOPMENT, 1000));
    expect(r.step(ENTER(1100))).toEqual([]);
    expect(r.state.mode).toBe('main');
    expect(r.state.armed).toBeNull();
    r.step(ENTER(1500));
    expect(r.state.mode).toBe('confirm');
    expect(sends(r.effects).filter((c) => c.cmd === 'drop')).toEqual([]);
  });

  it('only a new default pill restarts the Enter guard', () => {
    const r = settled(BEFORE_FC);
    r.step(pills(pillsOf('ROASTING', 'CHARGE', 'TP', 'DRY_END'), 200));
    expect(r.state.defaultChangedAt).toBe(0);
    r.step(pills(DEVELOPMENT, 300));
    expect(r.state.defaultChangedAt).toBe(300);
  });

  it('the guard also restarts when the default slot turns enabled or disabled', () => {
    const r = settled(BEFORE_FC);
    const stale: ReturnType<typeof pillsOf> = {
      defaultIndex: 3,
      pills: BEFORE_FC.pills.map((p) => (p.id === 'fc' ? { ...p, enabled: false } : p)),
    };
    r.step(pills(stale, 500));
    expect(r.state.defaultId).toBe('fc');
    expect(r.state.defaultChangedAt).toBe(500);
    r.step(pills(BEFORE_FC, 900));
    expect(r.state.defaultChangedAt).toBe(900);
  });

  it('Enter runs the next expected mark, not slot 0', () => {
    const r = settled(BEFORE_FC);
    expect(r.state.defaultId).toBe('fc');
    expect(r.step(ENTER(1000))).toEqual([{ kind: 'send', cmd: { cmd: 'mark', event: 'FC' } }]);
    const d = settled(DEVELOPMENT);
    d.step(ENTER(1000));
    expect(d.state.armed?.pill).toBe('drop');
  });

  it('Enter does nothing when the next expected slot is not enabled', () => {
    const r = runner();
    r.step(pills({ defaultIndex: 3, pills: BEFORE_TP.pills }, 0));
    expect(r.state.defaultId).toBe('fc');
    expect(r.step(ENTER(1000))).toEqual([]);
    expect(r.state.mode).toBe('main');
    expect(r.state.inFlight).toBe(false);
  });

  it('a press within 400 ms after the next expected mark changed is ignored', () => {
    const r = settled(BEFORE_TP);
    r.step(pills(BEFORE_FC, 1000));
    expect(r.step(ENTER(1399))).toEqual([]);
    expect(sends(r.step(ENTER(1400)))).toEqual([{ cmd: 'mark', event: 'FC' }]);
  });

  it('a digit for a disabled slot sends nothing and opens nothing', () => {
    const r = settled(BEFORE_FC);
    for (const index of [0, 4]) {
      expect(r.step(intent({ kind: 'run', index }, 1000)), String(index)).toEqual([]);
      expect(r.state.mode).toBe('main');
      expect(r.state.inFlight).toBe(false);
    }
    const idle = settled(IDLE_PILLS);
    expect(idle.step(intent({ kind: 'run', index: 3 }, 1000))).toEqual([]);
    expect(idle.state.mode).toBe('main');
    // An enabled slot still runs.
    expect(sends(r.step(intent({ kind: 'run', index: 2 }, 1000)))).toEqual([{ cmd: 'mark', event: 'DRY_END' }]);
  });

  it('a hotkey for a mark slot that is not enabled sends nothing and opens nothing', () => {
    const r = settled(BEFORE_FC);
    for (const pill of ['start', 'tp', 'sc'] as const) {
      expect(r.step(intent({ kind: 'hotkey', pill }, 1000)), pill).toEqual([]);
      expect(r.state.mode).toBe('main');
    }
  });

  it('Drop still arms and needs a second press', () => {
    const r = settled(BEFORE_FC);
    expect(r.step(intent({ kind: 'run', index: 5 }, 1000))).toEqual([]);
    expect(r.state.mode).toBe('confirm');
    expect(r.state.armed).toEqual({ pill: 'drop', at: 1000, batchId: null });
    expect(sends(r.effects)).toEqual([]);
    expect(r.step(CONFIRM(1100))).toEqual([]);
    expect(sends(r.step(CONFIRM(1500)))).toEqual([{ cmd: 'drop' }]);
  });

  it('Enter-Enter within 400 ms of arming does not drop', () => {
    const r = settled(DEVELOPMENT);
    r.step(ENTER(1000));
    expect(r.state.mode).toBe('confirm');
    expect(r.state.armed).toEqual({ pill: 'drop', at: 1000, batchId: null });
    expect(r.step(CONFIRM(1399))).toEqual([]);
    expect(r.state.mode).toBe('confirm');
    expect(r.state.armed).not.toBeNull();
  });

  it('Drop confirms between 400 ms and 5 s', () => {
    const r = settled(DEVELOPMENT);
    r.step(ENTER(1000));
    const out = r.step(CONFIRM(1400));
    expect(out).toEqual([{ kind: 'send', cmd: { cmd: 'drop' } }]);
    expectValid(sends(out)[0]!);
    expect(r.state.mode).toBe('main');
    expect(r.state.armed).toBeNull();
    expect(r.state.inFlight).toBe(true);

    const late = settled(DEVELOPMENT);
    late.step(ENTER(1000));
    expect(late.step(CONFIRM(5999))).toEqual([{ kind: 'send', cmd: { cmd: 'drop' } }]);
  });

  it('a digit arms Drop the same as Enter, and the Abort button sends abort', () => {
    const d = settled(DEVELOPMENT);
    d.step(intent({ kind: 'run', index: 5 }, 1000));
    expect(d.state.armed).toEqual({ pill: 'drop', at: 1000, batchId: null });
    const r = settled(BEFORE_TP);
    r.step(intent({ kind: 'hotkey', pill: 'abort' }, 1000));
    expect(r.state.armed).toEqual({ pill: 'abort', at: 1000, batchId: null });
    expect(r.step(CONFIRM(1500))).toEqual([{ kind: 'send', cmd: { cmd: 'abort' } }]);
  });

  it('a digit works right after a default change and an out-of-range digit does nothing', () => {
    const r = settled(BEFORE_TP);
    r.step(pills(BEFORE_FC, 1000));
    r.step(intent({ kind: 'run', index: 5 }, 1010));
    expect(r.state.mode).toBe('confirm');
    const q = settled(IDLE_PILLS);
    expect(q.step(intent({ kind: 'run', index: 8 }, 1000))).toEqual([]);
    expect(q.state.mode).toBe('main');
  });

  it('x cancels an armed Drop', () => {
    const r = settled(DEVELOPMENT);
    r.step(ENTER(1000));
    expect(r.step(intent({ kind: 'cancel' }, 1200))).toEqual([]);
    expect(r.state.mode).toBe('main');
    expect(r.state.armed).toBeNull();
    expect(r.step(CONFIRM(1500))).toEqual([]);
  });

  it('armed Drop expires after 5 s', () => {
    const r = settled(DEVELOPMENT);
    r.step(ENTER(1000));
    expect(r.step(CONFIRM(6000))).toEqual([]);
    expect(r.state.mode).toBe('main');
    expect(r.state.armed).toBeNull();

    const s = settled(DEVELOPMENT);
    s.step(ENTER(1000));
    s.step(intent({ kind: 'none' }, 7000));
    expect(s.state.mode).toBe('main');
    expect(s.state.armed).toBeNull();
  });

  it('a disconnect disarms and frees the in-flight lock', () => {
    const r = settled(DEVELOPMENT);
    r.step(ENTER(1000));
    r.step({ type: 'disconnected' });
    expect(r.state.mode).toBe('main');
    expect(r.state.armed).toBeNull();
    const t = settled(BEFORE_TP);
    t.step(ENTER(1000));
    expect(t.state.inFlight).toBe(true);
    t.step({ type: 'disconnected' });
    expect(t.state.inFlight).toBe(false);
  });

  it('Enter is ignored while a command is in flight', () => {
    const r = settled(BEFORE_TP);
    expect(sends(r.step(ENTER(1000)))).toHaveLength(1);
    expect(r.step(ENTER(2000))).toEqual([]);
    r.step({ type: 'result', ok: false, now: 2100 });
    expect(r.state.inFlight).toBe(false);
    expect(sends(r.step(ENTER(3000)))).toHaveLength(1);
  });

  it('a hotkey is not blocked by the guards', () => {
    const r = settled(BEFORE_TP);
    r.step(ENTER(1000));
    r.step(pills(BEFORE_FC, 1010));
    r.step(intent({ kind: 'hotkey', pill: 'dry' }, 1020));
    expect(sends(r.effects)).toEqual([
      { cmd: 'mark', event: 'TP' },
      { cmd: 'mark', event: 'DRY_END' },
    ]);
  });

  it('a hotkey for a mark that is not available yet sends nothing', () => {
    const r = settled(IDLE_PILLS);
    expect(r.step(intent({ kind: 'hotkey', pill: 'fc' }, 1000))).toEqual([]);
    expect(r.state.mode).toBe('main');
  });

  it('marks map to protocol events', () => {
    const map: Array<[PillId, string, ReturnType<typeof pillsOf>]> = [
      ['tp', 'TP', BEFORE_TP],
      ['dry', 'DRY_END', BEFORE_TP],
      ['fc', 'FC', BEFORE_FC],
      ['sc', 'SC', DEVELOPMENT],
    ];
    for (const [pill, event, set] of map) {
      const r = settled(set);
      const out = r.step(intent({ kind: 'hotkey', pill }, 1000));
      expect(sends(out)).toEqual([{ cmd: 'mark', event }]);
      expectValid(sends(out)[0]!);
    }
  });

  it('no pill or hotkey opens a prompt while a batch runs', () => {
    const everyPill: PillId[] = ['start', 'tp', 'dry', 'fc', 'sc', 'drop', 'abort', 'overlay_set', 'overlay_load', 'past'];
    for (const [state, set, batch] of [
      ['ROASTING', BEFORE_TP, BATCH],
      ['ROASTING', BEFORE_FC, BATCH],
      ['DEVELOPMENT', DEVELOPMENT, BATCH],
    ] as const) {
      for (const pill of everyPill) {
        const r = settled(set, ctx(state, batch));
        r.step(intent({ kind: 'hotkey', pill }, 1000));
        expect(r.state.prompt, `${state} ${pill}`).toBeNull();
        expect(r.state.mode, `${state} ${pill}`).not.toBe('prompt');
      }
      const e = settled(set, ctx(state, batch));
      e.step(ENTER(1000));
      expect(e.state.prompt, `${state} enter`).toBeNull();
      // Every key of the keyboard, through the key resolver as the app uses it.
      for (const key of 'abcdefghijklmnopqrstuvwxyz0123456789') {
        const k = settled(set, ctx(state, batch));
        k.step(intent(resolveKey(key, {}, 'main'), 1000));
        expect(k.state.prompt, `${state} key ${key}`).toBeNull();
        expect(k.state.mode, `${state} key ${key}`).not.toBe('prompt');
      }
    }
  });

  it('no input opens a prompt while the state is ROASTING', () => {
    const roasting = (): Run => settled(BEFORE_TP, ctx('ROASTING', BATCH));
    const inputs: FlowInput[] = [];
    // A digit for every slot, and a hotkey for every slot.
    for (let index = 0; index < 6; index++) inputs.push(intent({ kind: 'run', index }, 1000));
    for (const pill of MARK_SLOTS) inputs.push(intent({ kind: 'hotkey', pill }, 1000));
    inputs.push(ENTER(1000));
    for (const input of inputs) {
      const r = roasting();
      r.step(input);
      const label = JSON.stringify(input);
      expect(r.state.prompt, label).toBeNull();
      expect(r.state.mode, label).not.toBe('prompt');
    }
    // The slots that send or arm nothing but a mark leave the mode at main.
    for (const index of [0, 2, 3, 4]) {
      const r = roasting();
      r.step(intent({ kind: 'run', index }, 1000));
      expect(r.state.mode, `slot ${index}`).toBe('main');
    }
  });

  it('a confirmed Drop sends drop and leaves the flow in main with no prompt', () => {
    const r = settled(DEVELOPMENT, ctx('DEVELOPMENT', BATCH));
    r.step(intent({ kind: 'run', index: 5 }, 1000));
    expect(r.state.mode).toBe('confirm');
    expect(sends(r.step(CONFIRM(1500)))).toEqual([{ cmd: 'drop' }]);
    r.step({ type: 'result', ok: true, now: 1520 });
    r.step(pills(SUMMARY, 1540), ctx('SUMMARY', BATCH));
    expect(r.state.mode).toBe('main');
    expect(r.state.prompt).toBeNull();
  });

  it('set_roasted_weight is a valid command: the strip sends it, the flow never does', () => {
    expectValid({ cmd: 'set_roasted_weight', batchId: 'b-42', kg: 10.2 });
    // A whole sequence: Drop armed and confirmed, the summary state, Enter, every digit and every hotkey. `r.effects` holds the
    // effects of every step, so none of them may be a set_roasted_weight.
    const r = settled(DEVELOPMENT, ctx('DEVELOPMENT', BATCH));
    r.step(intent({ kind: 'run', index: 5 }, 1000));
    r.step(CONFIRM(1500));
    r.step({ type: 'result', ok: true, now: 1520 });
    r.step(pills(SUMMARY, 1540), ctx('SUMMARY', BATCH));
    let at = 2000;
    r.step(ENTER((at += 500)));
    r.step({ type: 'promptCancel', now: (at += 500) });
    for (let index = 0; index < 6; index++) r.step(intent({ kind: 'run', index }, (at += 500)));
    for (const pill of ['tp', 'dry', 'fc', 'sc', 'abort', 'overlay_set', 'overlay_load', 'past', 'email'] as const) {
      r.step(intent({ kind: 'hotkey', pill }, (at += 500)));
      r.step({ type: 'promptCancel', now: (at += 10) });
    }
    expect(r.effects.length).toBeGreaterThan(0); // the sequence did send things (drop, set_overlay ...): the check is not vacuous
    expect(sends(r.effects).some((c) => c.cmd === 'drop')).toBe(true);
    expect(sends(r.effects).filter((c) => c.cmd === 'set_roasted_weight')).toEqual([]);
  });

  it('overlay without a batch sends nothing and says so', () => {
    const o = settled(SUMMARY, ctx('SUMMARY', null));
    o.step(intent({ kind: 'hotkey', pill: 'overlay_set' }, 1000));
    expect(o.effects).toEqual([{ kind: 'message', key: 'flow.noBatch', error: true }]);
  });

  it('x in SUMMARY dismisses the summary; elsewhere cancel does nothing', () => {
    const r = settled(SUMMARY, ctx('SUMMARY', BATCH));
    const out = r.step(intent({ kind: 'cancel' }, 1000));
    expect(out).toEqual([{ kind: 'send', cmd: { cmd: 'dismiss_summary' } }]);
    expectValid(sends(out)[0]!);
    const q = settled(IDLE_PILLS);
    expect(q.step(intent({ kind: 'cancel' }, 1000))).toEqual([]);
  });

  it('summary pills overlay_set, overlay_load and past', () => {
    const r = settled(SUMMARY, ctx('SUMMARY', BATCH));
    const out = r.step(intent({ kind: 'hotkey', pill: 'overlay_set' }, 1000));
    expect(out).toEqual([{ kind: 'send', cmd: { cmd: 'set_overlay', batchId: 'b-42' } }]);
    expectValid(sends(out)[0]!);
    r.step({ type: 'result', ok: true, now: 1000 });
    expect(r.step(intent({ kind: 'hotkey', pill: 'past' }, 1000))).toEqual([{ kind: 'openList', purpose: 'past' }]);
    const idle = settled(IDLE_PILLS);
    expect(idle.step(intent({ kind: 'hotkey', pill: 'overlay_load' }, 1000))).toEqual([{ kind: 'openList', purpose: 'overlay' }]);
  });

  it('the default-change guard blocks at 399 ms and allows at 400 ms', () => {
    const blocked = runner();
    blocked.step(pills(BEFORE_TP, 1000));
    expect(blocked.step(ENTER(1399))).toEqual([]);
    const allowed = runner();
    allowed.step(pills(BEFORE_TP, 1000));
    expect(sends(allowed.step(ENTER(1400)))).toEqual([{ cmd: 'mark', event: 'TP' }]);
  });

  it('a digit arms, and a confirm under 400 ms of it is ignored', () => {
    const r = settled(DEVELOPMENT);
    r.step(intent({ kind: 'run', index: 5 }, 1000));
    expect(r.state.mode).toBe('confirm');
    expect(r.step(CONFIRM(1399))).toEqual([]);
    expect(r.state.mode).toBe('confirm');
    expect(sends(r.step(CONFIRM(1400)))).toEqual([{ cmd: 'drop' }]);
  });

  describe('armed Drop and Abort and the batch', () => {
    const batchB: BatchMeta = { ...BATCH, id: 'b-43' };

    it('a Drop armed on batch A does not drop batch B', () => {
      const r = settled(DEVELOPMENT, ctx('DEVELOPMENT', BATCH));
      r.step(ENTER(1000));
      expect(r.state.armed?.batchId).toBe('b-42');
      r.step(pills(pillsOf('ROASTING', 'CHARGE'), 1100), ctx('ROASTING', batchB));
      expect(r.state.mode).toBe('main');
      expect(r.state.armed).toBeNull();
      expect(r.step(CONFIRM(1600), ctx('ROASTING', batchB))).toEqual([]);
      expect(r.state.mode).toBe('main');
    });

    it('a confirm itself checks the batch when no pills input arrived', () => {
      const r = settled(DEVELOPMENT, ctx('DEVELOPMENT', BATCH));
      r.step(ENTER(1000));
      expect(r.step(CONFIRM(1600), ctx('DEVELOPMENT', batchB))).toEqual([]);
      expect(r.state.mode).toBe('main');
      expect(r.state.armed).toBeNull();
    });

    it('an armed Abort survives a pills change on the same batch (auto-TP) and still confirms', () => {
      const c = ctx('ROASTING', BATCH);
      const r = settled(BEFORE_TP, c);
      r.step(intent({ kind: 'hotkey', pill: 'abort' }, 1000));
      expect(r.state.armed?.pill).toBe('abort');
      r.step(pills(BEFORE_FC, 1100));
      expect(r.state.mode).toBe('confirm');
      expect(r.state.armed).not.toBeNull();
      expect(r.step(CONFIRM(1600))).toEqual([{ kind: 'send', cmd: { cmd: 'abort' } }]);
    });
  });


});

describe('email prompt', () => {
  const SUMMARY_BATCH: BatchMeta = { ...BATCH, id: '20261207-01', status: 'dropped', endedAt: 560_000 };
  const SUMMARY_DATA = { batchId: '20261207-01' } as NonNullable<Ctx['view']['summary']>;

  function emailCtx(over: Partial<Ctx['view']> = {}): Ctx {
    return {
      view: {
        ...ctx('SUMMARY', SUMMARY_BATCH).view,
        summary: SUMMARY_DATA,
        email: { ready: true, defaultTo: 'khach@example.com', queued: 0 },
        ...over,
      },
    };
  }

  /** A summary screen with email ready, its Email button pressed. */
  function emailPrompt(c: Ctx = emailCtx()): Run {
    const r = settled(SUMMARY, c);
    expect(r.step(intent({ kind: 'hotkey', pill: 'email' }, 1000))).toEqual([]);
    return r;
  }

  it('the email button opens a one-field prompt that defaults to the last recipient', () => {
    const r = emailPrompt();
    expect(r.state.mode).toBe('prompt');
    expect(r.state.prompt).toEqual({ kind: 'email', field: 0, values: ['khach@example.com'], batchId: '20261207-01', openedAt: 1000 });
  });

  it('the language chosen in the prompt goes with the report', () => {
    const r = emailPrompt();
    expect(sends(r.step({ type: 'promptSubmit', value: 'a@b.vn', locale: 'en', now: 1400 })))
      .toEqual([{ cmd: 'email', batchId: '20261207-01', to: 'a@b.vn', locale: 'en' }]);
  });

  it('an Enter within 400 ms of the prompt opening is ignored; after it an address sends', () => {
    const r = emailPrompt();
    expect(r.step(submit('', 1100))).toEqual([]);
    expect(r.step(submit('a@b.vn', 1399))).toEqual([]);
    expect(r.state.mode).toBe('prompt');
    expect(r.state.inFlight).toBe(false);
    expect(r.state.error).toBeNull();
    // x still cancels at once, and Enter after the guard sends what is typed.
    expect(sends(r.step(submit('khach@example.com', 1400)))).toEqual([{ cmd: 'email', batchId: '20261207-01', to: 'khach@example.com' }]);
    const c = emailPrompt();
    expect(c.step(submit('x', 1050))).toEqual([]);
    expect(c.state.mode).toBe('main');
  });

  it('the prompt has no default before the first send', () => {
    const r = emailPrompt(emailCtx({ email: { ready: true, defaultTo: null, queued: 0 } }));
    expect(r.state.prompt?.values).toEqual(['']);
  });

  it('email prompt rejects a bad address and keeps the field', () => {
    const r = emailPrompt();
    for (const bad of ['khach', 'a@b', 'a b@c.vn', 'a@b.vn, c@d.vn', '<a@b.vn>', `${'a'.repeat(250)}@b.vn`]) {
      expect(r.step(submit(bad, 2000))).toEqual([]);
      expect(r.state.error).toBe('mail.invalidAddress');
      expect(r.state.mode).toBe('prompt');
      expect(r.state.prompt).toMatchObject({ kind: 'email', field: 0 });
      expect(r.state.inFlight).toBe(false);
    }
    // A good address after the error clears it.
    expect(sends(r.step(submit('khach@example.com', 2100)))).toHaveLength(1);
    expect(r.state.error).toBeNull();
  });

  it('email submit sends email with the summary batch', () => {
    const r = emailPrompt();
    const out = r.step(submit('  Khach@Example.com ', 2000));
    expect(out).toEqual([
      {
        kind: 'send',
        cmd: { cmd: 'email', batchId: '20261207-01', to: 'Khach@Example.com' },
        ok: { key: 'mail.queued', params: { to: 'Khach@Example.com' } },
      },
    ]);
    expectValid(sends(out)[0]!);
    // The prompt waits for the result, so a refusal keeps the address.
    expect(r.state.mode).toBe('prompt');
    expect(r.state.inFlight).toBe(true);
    expect(r.step(submit('khach@example.com', 2010))).toEqual([]);
  });

  it('Enter on an empty field cancels, and sends nothing even with a default recipient', () => {
    const r = emailPrompt();
    expect(r.state.prompt?.values).toEqual(['khach@example.com']);
    expect(r.step(submit('', 2000))).toEqual([]);
    expect(r.state.mode).toBe('main');
    expect(r.state.prompt).toBeNull();
    expect(r.state.inFlight).toBe(false);
    for (const blank of [' ', '   ']) {
      const again = emailPrompt();
      expect(again.step(submit(blank, 2000)), JSON.stringify(blank)).toEqual([]);
      expect(again.state.prompt).toBeNull();
    }
  });

  it('the Enter habit (Enter four times on the summary, 450 ms apart) never sends an email', () => {
    // Enter on the summary is Charge: it sends start_batch from the defaults, and more Enters follow nothing from it.
    const r = settled(SUMMARY, emailCtx());
    let at = 1000;
    const press = (): Effect[] => r.step({ type: 'promptSubmit', value: '', now: (at += 450) });
    const effects: Effect[] = [];
    for (let i = 0; i < 4; i++) effects.push(...(r.state.mode === 'prompt' ? press() : r.step(ENTER((at += 450)))));
    // Enter on the summary is Charge: the only thing it may send is a start_batch from the defaults, never an email.
    expect(sends(effects).filter((c) => c.cmd !== 'start_batch')).toEqual([]);
    expect(sends(effects).filter((c) => c.cmd === 'email')).toEqual([]);
  });

  it('an empty field with no default cancels', () => {
    const r = emailPrompt(emailCtx({ email: { ready: true, defaultTo: null, queued: 0 } }));
    expect(r.step(submit('', 2000))).toEqual([]);
    expect(r.state.mode).toBe('main');
    expect(r.state.prompt).toBeNull();
  });

  it('the email goes to the batch the prompt was opened on, not the one on screen at submit', () => {
    const r = emailPrompt();
    const other = emailCtx({ summary: { batchId: '20261207-09' } as NonNullable<Ctx['view']['summary']> });
    expect(sends(r.step(submit('a@b.vn', 2000), other))).toEqual([{ cmd: 'email', batchId: '20261207-01', to: 'a@b.vn' }]);
  });

  it('x cancels the email prompt', () => {
    for (const typed of ['x', 'X', ' x ']) {
      const r = emailPrompt();
      expect(r.step(submit(typed, 2000)), typed).toEqual([]);
      expect(r.state.mode, typed).toBe('main');
      expect(r.state.prompt, typed).toBeNull();
      expect(r.state.error, typed).toBeNull();
    }
  });

  it('Esc cancels it', () => {
    const r = emailPrompt();
    r.step({ type: 'promptCancel', now: 2000 });
    expect(r.state.mode).toBe('main');
    expect(r.state.prompt).toBeNull();
  });

  const email = (now: number): FlowInput => intent({ kind: 'hotkey', pill: 'email' }, now);

  // Each closes back to main at 2000; an Enter at 2100 must not run the default (Charge here).
  const closes: Array<[string, (r: Run) => void]> = [
    ['an x submit', (r) => r.step(submit('x', 2000))],
    ['Esc', (r) => r.step({ type: 'promptCancel', now: 2000 })],
  ];
  it.each(closes)('%s closes to main and the default waits 400 ms', (_name, close) => {
    const r = emailPrompt();
    close(r);
    expect(r.state.mode).toBe('main');
    expect(r.step(ENTER(2100))).toEqual([]);
    expect(sends(r.step(ENTER(2500)))).toEqual([{ cmd: 'start_batch', lot: 'Lot 7', weightKg: 12.5 }]);
  });

  it('an ok result closes the prompt, and Enter waits 400 ms', () => {
    const r = emailPrompt();
    r.step(submit('khach@example.com', 2000));
    r.step({ type: 'result', ok: true, now: 2010 });
    expect(r.state.mode).toBe('main');
    expect(r.state.prompt).toBeNull();
    // The Enter that closed the prompt must not also run the Email pill again.
    expect(r.step(ENTER(2100))).toEqual([]);
    expect(r.state.mode).toBe('main');
    // Later the default (Charge) runs as usual.
    expect(sends(r.step(ENTER(2500)))).toEqual([{ cmd: 'start_batch', lot: 'Lot 7', weightKg: 12.5 }]);
  });

  it('a refused email keeps the prompt and the address', () => {
    const r = emailPrompt();
    r.step(submit('khach@example.com', 2000));
    r.step({ type: 'result', ok: false, now: 2010 });
    expect(r.state.mode).toBe('prompt');
    expect(r.state.prompt).toMatchObject({ kind: 'email', values: ['khach@example.com'] });
    expect(r.state.prompt?.sending).toBeUndefined();
    expect(r.state.inFlight).toBe(false);
    expect(sends(r.step(submit('khach@example.com', 2100)))).toHaveLength(1);
  });

  it('Esc while the mail is out releases Enter; the late answer opens and closes nothing', () => {
    const r = emailPrompt();
    expect(sends(r.step(submit('thu@example.com', 2000)))).toHaveLength(1);
    expect(r.state.inFlight).toBe(true);
    r.step({ type: 'promptCancel', now: 2100 });
    expect(r.state.mode).toBe('main');
    expect(r.state.prompt).toBeNull();
    expect(r.state.inFlight).toBe(false);
    // The answer comes much later: it only releases, and opens or closes nothing.
    r.step({ type: 'result', ok: true, now: 3000 });
    expect(r.state.mode).toBe('main');
    expect(r.state.prompt).toBeNull();
  });

  it('an x submit while the mail is out releases Enter too', () => {
    const r = emailPrompt();
    r.step(submit('thu@example.com', 2000));
    r.step(submit('x', 2100));
    expect(r.state.inFlight).toBe(false);
    expect(r.state.prompt).toBeNull();
  });

  it('without email set up the Email press says so and opens nothing', () => {
    const r = settled(SUMMARY, emailCtx({ email: { ready: false, defaultTo: null, queued: 0 } }));
    r.step(email(1000));
    expect(r.effects).toEqual([{ kind: 'message', key: 'web.sum.mailNotSetup', error: true }]);
    expect(r.state.mode).toBe('main');
  });

  it('outside the summary it points to the past batches', () => {
    const r = settled(IDLE_PILLS, { view: { ...ctx().view, email: { ready: true, defaultTo: null, queued: 0 } } });
    r.step(email(1000));
    expect(r.effects).toEqual([{ kind: 'message', key: 'mail.openPast', error: false }]);
    expect(r.state.mode).toBe('main');
  });

  it('on a summary the daemon has not sent yet it says there is no batch', () => {
    const r = settled(SUMMARY, emailCtx({ summary: null }));
    r.step(email(1000));
    expect(r.effects).toEqual([{ kind: 'message', key: 'flow.noBatch', error: true }]);
  });
});
