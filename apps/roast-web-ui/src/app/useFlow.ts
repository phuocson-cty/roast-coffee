import type { Locale } from '@roast/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Result } from '@roast/core';
import { t } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { errorText } from './errorText';
import { shouldIgnorePress } from './pressGuard';
import { flowStep, initialFlow, pillsFor, type Effect, type FlowInput, type FlowState, type Intent, type PillId, type ViewModel } from '@roast/client';

export interface FlowHooks {
  openList(purpose: 'past' | 'overlay'): void;
}

export interface FlowApi {
  flow: FlowState;
  /** Runs one action button: a confirm pill arms first and runs on its second press. */
  run(pill: PillId): void;
  intent(i: Intent): void;
  promptSubmit(value: string, locale?: Locale): void;
  promptCancel(): void;
}

type SendOk = Extract<Effect, { kind: 'send' }>['ok'];

const failed = (err: unknown): Result<never> => ({
  ok: false,
  code: 'INTERNAL',
  message: err instanceof Error ? err.message : String(err),
});

/** An armed Drop or Abort expires on a tick; this is how often the flow hears the time. */
const TICK_MS = 500;

/**
 * Drives the `flowStep` reducer of @roast/client for the browser (see the contract in packages/client/src/flow.ts):
 * the clock is performance.now(), every send is answered by a result after the pills of the same render, and an armed
 * Drop or Abort is ticked so it expires.
 */
export function useFlow(
  view: ViewModel,
  send: (c: Command) => Promise<Result<unknown>>,
  notify: (text: string, kind: 'info' | 'error') => void,
  hooks: FlowHooks,
): FlowApi {
  const flowRef = useRef<FlowState>(initialFlow());
  const [flow, setFlow] = useState<FlowState>(flowRef.current);
  // Results wait here until the effect below has fed the pills of the same render.
  const results = useRef<Array<{ result: Result<unknown>; ok: SendOk }>>([]);
  const [resultTick, setResultTick] = useState(0);

  // The flow is stepped from callbacks that outlive a render.
  const viewRef = useRef(view);
  viewRef.current = view;
  const sendRef = useRef(send);
  sendRef.current = send;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;

  const feed = useCallback((input: FlowInput): void => {
    const current = viewRef.current;
    const step = flowStep(flowRef.current, input, { view: current });
    flowRef.current = step.state;
    setFlow(step.state);
    for (const effect of step.effects) {
      switch (effect.kind) {
        case 'send':
          // Every send is answered with a result, a rejected or throwing one included.
          void Promise.resolve()
            .then(() => sendRef.current(effect.cmd))
            .catch(failed)
            .then((result) => {
              results.current.push({ result, ok: effect.ok });
              setResultTick((n) => n + 1);
            });
          break;
        case 'message':
          notifyRef.current(t(current.locale, effect.key), effect.error ? 'error' : 'info');
          break;
        case 'openList':
          hooksRef.current.openList(effect.purpose);
          break;
      }
    }
  }, []);

  const now = (): number => performance.now();

  // The slots the flow knows; none while disconnected.
  const { pills, defaultIndex } = useMemo(
    () => (view.connected ? pillsFor({ state: view.state, events: view.events }) : { pills: [], defaultIndex: 0 }),
    [view.connected, view.state, view.events],
  );
  // What the flow reads of the pills: the slots, which are enabled, and the next expected one (not the marks' times). The state
  // is in the key too: Charge is ignored for 2 s after it becomes IDLE or SUMMARY, and the flow learns of the change from this input
  // (a dismissed summary changes no pill).
  const pillKey = `${view.state}:${pills.map((p) => `${p.id}${p.enabled ? '+' : '-'}`).join(',')}@${defaultIndex}`;
  const lastPillKey = useRef<string | null>(null);
  const wasConnected = useRef(false);

  useEffect(() => {
    if (wasConnected.current && !view.connected) feed({ type: 'disconnected' });
    wasConnected.current = view.connected;
    if (lastPillKey.current !== pillKey) {
      lastPillKey.current = pillKey;
      feed({ type: 'pills', pills, defaultIndex, now: now() });
    }
    // After the pills, so the default guard is already running when the operator can press Enter again.
    for (const { result, ok } of results.current.splice(0)) {
      if (!result.ok) notifyRef.current(errorText(viewRef.current.locale, result), 'error');
      else if (ok) notifyRef.current(t(viewRef.current.locale, ok.key, ok.params), 'info');
      feed({ type: 'result', ok: result.ok, now: now() });
    }
    // The view object changes on every server push; pills and results are what this feeds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, resultTick]);

  // While a Drop or Abort waits for its confirming press, the flow hears the time so it can expire.
  const armed = flow.armed !== null;
  useEffect(() => {
    if (!armed) return;
    const timer = setInterval(() => feed({ type: 'intent', intent: { kind: 'none' }, now: now() }), TICK_MS);
    return () => clearInterval(timer);
  }, [armed, feed]);

  const intent = useCallback((i: Intent): void => feed({ type: 'intent', intent: i, now: now() }), [feed]);

  // A keyboard hotkey or digit is the same press as a button: it gets the same guard (Enter has it inside the flow).
  const guardedIntent = useCallback(
    (i: Intent): void => {
      if ((i.kind === 'hotkey' || i.kind === 'run') && shouldIgnorePress(flowRef.current, now())) return;
      intent(i);
    },
    [intent],
  );

  const run = useCallback(
    (pill: PillId): void => {
      const cur = flowRef.current;
      if (cur.mode === 'confirm' && cur.armed) {
        if (cur.armed.pill === pill) return intent({ kind: 'confirm' });
        intent({ kind: 'cancel' }); // another button: drop the armed one first
      }
      // A double tap must not run two marks: Enter has this guard in the flow, a button press gets it here.
      if (shouldIgnorePress(flowRef.current, now())) return;
      intent({ kind: 'hotkey', pill });
    },
    [intent],
  );

  const promptSubmit = useCallback((value: string, locale?: Locale): void => feed({ type: 'promptSubmit', value, locale, now: now() }), [feed]);

  const promptCancel = useCallback((): void => feed({ type: 'promptCancel', now: now() }), [feed]);

  return { flow, run, intent: guardedIntent, promptSubmit, promptCancel };
}
