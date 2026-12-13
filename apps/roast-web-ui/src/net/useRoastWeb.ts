import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Result } from '@roast/core';
import { appReducer, viewFor, type ViewModel } from '@roast/client';
import type { Locale } from '@roast/i18n';
import { t } from '@roast/i18n';
import type { Command, ServerMessage } from '@roast/protocol/browser';
import { NO_PIN, type BridgeOpFn, type PinState } from '../app/pinModel';
import { appLogin, appLogout, fetchAppStatus, INITIAL_LOCK, lockStep, recheckDelay, type LockState } from './appAuth';
import { Connection, type SocketLike } from './connection';
import { wsUrl } from './socket';

/** The whole-app lock: the page shows its PIN screen unless `step` is `open`; nothing connects before that. */
export interface AppLock {
  step: LockState['step'];
  /** True when the server has an app PIN, so there is something to sign out of. */
  enabled: boolean;
  /** Why the last try did not open the app, or null. */
  reason: LockState['reason'];
  /** Sends the PIN to the login route; the app opens (and connects) when it is right. */
  submit(pin: string): Promise<void>;
  /** Ends the session and returns to the PIN screen. */
  signOut(): Promise<void>;
}

export interface RoastWeb {
  lock: AppLock;
  view: ViewModel;
  /** Runs one command on roastd; resolves with its result, or a failure when the socket is not open (nothing is queued). */
  send(c: Command): Promise<Result<unknown>>;
  /** Shows a line in the message strip. */
  notify(text: string, kind: 'info' | 'error'): void;
  /** Set while the web server says it cannot reach roastd; cleared by the next snapshot. */
  bridgeError: string | null;
  /** Registers the one handler that sees every server push (the newest registration replaces the older). */
  onServer(fn: (m: ServerMessage) => void): void;
  /** What the bridge says about the e-mail PIN: whether one is set and whether this connection is unlocked. */
  pin: PinState;
  /** The same state read synchronously: it is already current when a result settles a waiter, which a render snapshot is not. */
  getPin(): PinState;
  /** Runs one of the bridge's own PIN operations; resolves with its result, or a failure when the socket is not open. */
  bridgeOp: BridgeOpFn;
}

/** One WebSocket to the web server, reconnecting with backoff; `operator` changes reconnect. */
export function useRoastWeb(operator: string | null, deviceLocale: Locale | null): RoastWeb {
  const [view, dispatch] = useReducer(appReducer, deviceLocale, viewFor);
  useEffect(() => dispatch({ type: 'deviceLocale', locale: deviceLocale }), [deviceLocale]);
  const [lockState, lockDispatch] = useReducer(lockStep, INITIAL_LOCK);
  const lockStepRef = useRef(lockState.step);
  lockStepRef.current = lockState.step;
  /** Sockets in a row that closed before they ever opened (the server refused the upgrade, or is down). */
  const refusalsRef = useRef(0);
  const connectEnabled = lockState.step === 'open';
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [pin, setPin] = useState<PinState>(NO_PIN);
  const pinRef = useRef<PinState>(NO_PIN);
  const applyPin = useCallback((p: PinState): void => {
    pinRef.current = p; // first, so whoever runs next (a settled waiter) reads the new state
    setPin(p);
  }, []);
  const getPin = useCallback((): PinState => pinRef.current, []);

  // Read by long-lived socket callbacks, which must not see the render they were created in.
  const localeRef = useRef(view.locale);
  localeRef.current = view.locale;
  const connectionRef = useRef<Connection | null>(null);
  const serverHandlerRef = useRef<((m: ServerMessage) => void) | null>(null);

  // Asks whether the app is locked before any socket opens (a blank page), and again after a socket the server refused
  // (the app stays on screen with its reconnecting banner; only a `locked` answer replaces it).
  useEffect(() => {
    if (lockState.step !== 'checking' && lockState.step !== 'rechecking') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void fetchAppStatus().then((s) => {
        if (!cancelled) lockDispatch({ type: 'status', enabled: s.enabled, locked: s.locked });
      });
    }, recheckDelay(refusalsRef.current));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lockState.step]);

  useEffect(() => {
    if (!connectEnabled) return;
    const connection = new Connection({
      open: () => new WebSocket(wsUrl(window.location, operator)) as unknown as SocketLike,
      notConnected: () => t(localeRef.current, 'flow.notConnected'),
      onServer: (msg) => {
        dispatch({ type: 'server', msg, at: Date.now() });
        serverHandlerRef.current?.(msg);
      },
      onError: (text) => dispatch({ type: 'message', text, kind: 'error', at: Date.now() }),
      onBridgeError: setBridgeError,
      onPin: applyPin,
      onOpen: () => {
        refusalsRef.current = 0;
      },
      onLost: (error) => {
        const at = Date.now();
        dispatch({ type: 'disconnected', at });
        dispatch({ type: 'reconnecting', error, at });
      },
      // Most likely the server refused the upgrade (401, the app PIN) or is down: the status re-check (with its own
      // backoff) decides whether to connect again.
      onRefused: () => {
        refusalsRef.current += 1;
        lockDispatch({ type: 'refused' });
      },
    });
    connectionRef.current = connection;
    connection.start();
    return () => {
      connectionRef.current = null;
      connection.stop();
    };
  }, [operator, applyPin, connectEnabled]);

  /** What a send answers while there is no connection to ask. */
  const offline = useCallback(
    (): Promise<Result<unknown>> => Promise.resolve({ ok: false, code: 'INTERNAL', message: t(localeRef.current, 'flow.notConnected') }),
    [],
  );
  const send = useCallback((c: Command): Promise<Result<unknown>> => connectionRef.current?.send(c) ?? offline(), [offline]);
  const bridgeOp = useCallback<BridgeOpFn>((op, args) => connectionRef.current?.bridgeOp(op, args) ?? offline(), [offline]);

  // The PIN lives in this call's argument only: it is not logged, stored, shown or put in a URL.
  const submit = useCallback(async (pin: string): Promise<void> => {
    if (lockStepRef.current !== 'locked') return;
    lockDispatch({ type: 'submit' });
    const result = await appLogin(pin);
    if (result.ok) refusalsRef.current = 0;
    lockDispatch({ type: 'result', result });
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    await appLogout();
    dispatch({ type: 'disconnected', at: Date.now() });
    applyPin(NO_PIN);
    lockDispatch({ type: 'signedOut' });
  }, [applyPin]);

  const lock = useMemo<AppLock>(
    () => ({ step: lockState.step, enabled: lockState.enabled, reason: lockState.reason, submit, signOut }),
    [lockState, submit, signOut],
  );

  const notify = useCallback((text: string, kind: 'info' | 'error'): void => {
    dispatch({ type: 'message', text, kind, at: Date.now() });
  }, []);

  const onServer = useCallback((fn: (m: ServerMessage) => void): void => {
    serverHandlerRef.current = fn;
  }, []);

  return { lock, view, send, notify, bridgeError, onServer, pin, getPin, bridgeOp };
}
