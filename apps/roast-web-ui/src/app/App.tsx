import { isRoasting } from '@roast/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { longBatchMinutes } from '@roast/client';
import { t, type Locale } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { AppLockScreen } from '../components/AppLockScreen';
import { OperatorDialog } from '../components/OperatorDialog';
import { PinDialog } from '../components/PinDialog';
import { VoiceDialog } from '../components/VoiceDialog';
import { DeviceCard } from '../components/settings/DeviceCard';
import { PromptDialog } from '../components/PromptDialog';
import { ResetDialog } from '../components/settings/ResetDialog';
import { SetupBanner } from '../components/settings/SetupBanner';
import { VoiceCard } from '../components/settings/VoiceCard';
import { Toast, useToast } from '../components/Toast';
import { TopBar, type TabId } from '../components/TopBar';
import { LongBatchBanner, WarningBanner } from '../components/WarningBanner';
import { useRoastWeb } from '../net/useRoastWeb';
import { batchesOf, dayStart } from '../review/dayReview';
import { useBatches } from '../review/useBatches';
import { shortBatchId } from '../review/lastBatchLine';
import { BatchesScreen } from '../screens/BatchesScreen';
import { asksForDay, DayStartScreen } from '../screens/DayStartScreen';
import { DayReviewScreen } from '../screens/DayReviewScreen';
import { RoastScreen } from '../screens/RoastScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SummaryScreen } from '../screens/SummaryScreen';
import { addRecent, loadRecent, persistRecent, type RecentStorage } from '../settings/operators';
import { LANGUAGE_STORAGE_KEY, loadLanguage } from '../settings/language';
import { dropOnLock } from '../settings/session';
import { useChangePin } from '../settings/useChangePin';
import { useResetDialog } from '../settings/useResetDialog';
import { useSettings } from '../settings/useSettings';
import { applyTheme, loadTheme, THEMES, THEME_STORAGE_KEY, type ThemeName } from '../theme/tokens';
import { useVoice } from '../voice/useVoice';
import { gateSend } from './gateSend';
import { noteCommand, quickSend } from './quickLog';
import { restoreFocus } from './restoreFocus';
import { draftToDefaults, isNewBatch, untouchedDraft, type StartDraft } from './startDraft';
import { createPinGate, type PinAsk } from './pinGate';
import { closedSummary, isSummaryOpen, openSummary, type SummaryOpen } from './summaryOpen';
import { useFlow } from './useFlow';
import { useHotkeys } from './useHotkeys';

export const OPERATOR_STORAGE_KEY = 'roast.operator';

function readOperator(): string {
  try {
    return window.localStorage.getItem(OPERATOR_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

/** The browser storage, or one that holds nothing when the browser refuses access (private mode). */
function recentStorage(): RecentStorage {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {} };
  }
}

function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // private mode or a full quota: the choice lasts until the page closes
  }
}

export function App() {
  const [operator, setOperator] = useState(readOperator);
  const [tab, setTab] = useState<TabId>('roast');
  const [theme, setTheme] = useState<ThemeName>(() => loadTheme(window.localStorage));
  // The language picked on this phone; until one is, it follows the roastery's.
  const [language, setLanguage] = useState<Locale | null>(() => loadLanguage(recentStorage()));
  // The note typed and not yet sent. Held here: it outlives the roast screen (a tab change, Details) and waits for the next batch.
  const [note, setNote] = useState('');

  const { lock, view, send, notify, bridgeError, onServer, pin, getPin, bridgeOp } = useRoastWeb(operator === '' ? null : operator, language);
  const voice = useVoice({ locale: view.locale, enabled: lock.step === 'open', onServer, notify });

  // ---- who is roasting: the dialog opens from the next-batch card and from Settings; nothing waits for a name ----
  const [recent, setRecent] = useState<string[]>(() => loadRecent(recentStorage()));
  const recentRef = useRef(recent);
  recentRef.current = recent;
  const [picking, setPicking] = useState(false);
  // Bumped by a deliberate Lock now or a sign out: the Settings screen is made anew, with nothing of the old data.
  const [session, setSession] = useState(0);
  const [afterLock, setAfterLock] = useState(false);
  const operatorRef = useRef(operator);
  operatorRef.current = operator;
  const pickerReturnRef = useRef<HTMLElement | null>(null);

  // ---- the e-mail PIN: the dialog life is in createPinGate; this renders it and keeps the focus tidy ----
  const [pinAsk, setPinAsk] = useState<PinAsk | null>(null);
  const connectedRef = useRef(view.connected);
  connectedRef.current = view.connected;
  const localeRef = useRef(view.locale);
  localeRef.current = view.locale;
  const returnToRef = useRef<HTMLElement | null>(null);
  const pinShownRef = useRef(false);

  const showPin = useCallback((ask: PinAsk | null): void => {
    if (ask && !pinShownRef.current) {
      const active = document.activeElement;
      returnToRef.current = active instanceof HTMLElement ? active : null;
    }
    pinShownRef.current = ask !== null;
    setPinAsk(ask);
    if (ask === null) {
      // Back to the field the operator was typing in (the e-mail prompt), unless the send closed it.
      const back = returnToRef.current;
      returnToRef.current = null;
      restoreFocus(back);
    }
  }, []);

  const gate = useMemo(
    () => createPinGate({ getPin, isConnected: () => connectedRef.current, bridgeOp, show: showPin }),
    [getPin, bridgeOp, showPin],
  );
  const changePin = useChangePin(bridgeOp, view.locale, notify);
  const gatedSend = useMemo(
    () =>
      gateSend(send, gate.ensureUnlocked, (c) =>
        t(localeRef.current, c.cmd === 'email' || c.cmd === 'test_email' ? 'web.pin.cancelled' : 'web.pin.cancelledSettings'),
      ),
    [send, gate],
  );

  // Right after an operator change the old snapshot can still say connected: the bridge notice covers that gap.
  const offline = !view.connected || bridgeError !== null;
  const settingsApi = useSettings({ send: gatedSend, offline, isUnlocked: () => getPin().unlocked, roastRunning: isRoasting(view.state), locale: view.locale });
  // The PIN was entered somewhere other than the Settings screen (Set PIN or Change PIN on the device card) while the
  // screen shows its locked placeholder: read the settings now instead of leaving the Unlock button to be pressed.
  const settingsLocked = settingsApi.locked;
  const settingsLoading = settingsApi.loading;
  const loadSettingsNow = settingsApi.load;
  useEffect(() => {
    if (pin.unlocked && tab === 'settings' && settingsLocked && !settingsLoading) void loadSettingsNow();
  }, [pin.unlocked, tab, settingsLocked, settingsLoading, loadSettingsNow]);
  const resetDialog = useResetDialog(settingsApi, view.state, view.locale, notify);

  // What the operator changed on the next-batch card since the last Charge; the flow sends the draft over the server's defaults.
  // A new batch (a Charge, here or elsewhere) starts it over. A batch going away (summary dismissed, abort) keeps it.
  const [draft, setDraft] = useState<StartDraft>(untouchedDraft);
  const seenBatchId = useRef<string | null>(null);
  const batchId = view.batch?.id ?? null;
  useEffect(() => {
    if (isNewBatch(seenBatchId.current, batchId)) setDraft(untouchedDraft);
    if (batchId !== null) seenBatchId.current = batchId;
  }, [batchId]);
  const flowView = useMemo(() => ({ ...view, defaults: draftToDefaults(draft, view.defaults) }), [view, draft]);

  const flowApi = useFlow(flowView, gatedSend, notify, { openList: () => setTab('batches') });
  const { flow } = flowApi;

  // The full summary of the batch just dropped is opened on demand (the strip's Details button), never by Drop itself. A new
  // batch closes it (see summaryOpen.ts).
  const [summaryState, setSummaryState] = useState<SummaryOpen>(closedSummary);
  const currentBatchId = view.batch?.id ?? null;
  const summaryOpen = isSummaryOpen(summaryState, currentBatchId);
  const showSummary = useCallback(() => setSummaryState(openSummary(currentBatchId)), [currentBatchId]);
  const closeSummary = useCallback(() => setSummaryState(closedSummary), []);

  // The link dropped with the dialog open: nothing can be answered, so the send gives up (its toast says not connected).
  useEffect(() => {
    if (!view.connected) gate.disconnected();
  }, [view.connected, gate]);
  const cancelChangePin = changePin.cancel;
  useEffect(() => {
    if (!view.connected) cancelChangePin();
  }, [view.connected, cancelChangePin]);

  // While the PIN dialog (or the reset dialog) is open everything behind it is inert: Tab and Shift+Tab stay in the dialog
  // and Esc reaches only it. The PIN dialog wins: it can open over the reset dialog when the unlock was lost.
  const appRef = useRef<HTMLDivElement>(null);
  const pinOpen = pinAsk !== null;
  const resetOpen = resetDialog.open;
  const changePinOpen = changePin.open && !pinOpen; // the gate dialog wins: only one PIN dialog is ever drawn
  const modal = pinOpen || changePinOpen ? '.dialog.pin' : resetOpen ? '.dialog.reset' : picking ? '.dialog.operator' : voice.ask ? '.dialog.voice' : null;
  useEffect(() => {
    const root = appRef.current;
    if (modal === null || !root) return;
    const made: Element[] = [];
    for (const child of Array.from(root.children)) {
      // Not the toast: it lies above the dialog to be read, and tapped away.
      if (child.matches('.toast') || child.querySelector(modal) || (child as HTMLElement).inert) continue;
      (child as HTMLElement).inert = true;
      made.push(child);
    }
    return () => made.forEach((el) => ((el as HTMLElement).inert = false));
  }, [modal]);

  useEffect(() => {
    applyTheme(document.documentElement, theme);
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const chooseTheme = useCallback((name: ThemeName): void => {
    store(THEME_STORAGE_KEY, name);
    setTheme(name);
  }, []);

  const chooseLanguage = useCallback((locale: Locale): void => {
    store(LANGUAGE_STORAGE_KEY, locale);
    setLanguage(locale);
  }, []);

  useEffect(() => {
    document.documentElement.lang = view.locale;
  }, [view.locale]);

  const closePicker = useCallback((): void => {
    setPicking(false);
    const back = pickerReturnRef.current;
    pickerReturnRef.current = null;
    restoreFocus(back);
  }, []);

  const openPicker = useCallback((): void => {
    const active = document.activeElement;
    pickerReturnRef.current = active instanceof HTMLElement ? active : null;
    setPicking(true);
  }, []);

  const saveOperator = useCallback(
    (name: string): void => {
      store(OPERATOR_STORAGE_KEY, name);
      // Built on the list in memory, so the names still build up when the browser refuses to store them.
      let list = recentRef.current;
      if (operatorRef.current !== '') list = addRecent(list, operatorRef.current); // the name being left is a recent name too
      list = addRecent(list, name);
      persistRecent(recentStorage(), list);
      setRecent(list);
      setOperator(name); // changes the hello, so the socket reconnects with the name
      closePicker();
    },
    [closePicker],
  );

  // Settings data is PIN-gated, reads included. A deliberate lock or sign out drops it all (the automatic cases, an operator
  // change reconnect or another tab re-locking this connection, keep what is on screen as before).
  const resetSettingsSession = settingsApi.resetSession;
  const cancelResetDialog = resetDialog.cancel;
  const dropSettings = useCallback(
    (fromLock: boolean): void => {
      resetSettingsSession();
      cancelResetDialog();
      cancelChangePin();
      setSession((n) => n + 1);
      setAfterLock(fromLock);
    },
    [resetSettingsSession, cancelResetDialog, cancelChangePin],
  );

  const lockNow = useCallback(async (): Promise<void> => {
    let ok = false;
    try {
      ok = (await bridgeOp('lock', {})).ok;
    } catch {
      ok = false;
    }
    if (ok) dropSettings(true);
    notify(t(localeRef.current, ok ? 'web.dev.locked' : 'web.dev.lockFailed'), ok ? 'info' : 'error');
  }, [bridgeOp, notify, dropSettings]);

  // The app session ended without a click on Sign out (roast-web restarted, the session expired, a sign out in another tab): the
  // lock screen is up, so what was read behind the Settings PIN must not survive into the next login.
  const lockStep = lock.step;
  const prevLockStep = useRef(lockStep);
  useEffect(() => {
    const prev = prevLockStep.current;
    prevLockStep.current = lockStep;
    if (!dropOnLock(prev, lockStep)) return;
    dropSettings(false);
    setPicking(false);
    setTab('roast');
  }, [lockStep, dropSettings]);

  const signOut = useCallback(async (): Promise<void> => {
    dropSettings(false);
    setPicking(false);
    setTab('roast'); // the next login starts on the Roast tab, not on Settings
    await lock.signOut();
  }, [dropSettings, lock]);

  // The start of the roast day comes first, unless this page was told that every batch is charged by hand.
  const [noDay, setNoDay] = useState(false);
  // The day that has just ended is looked through before anything else (batches charged from then on).
  const [reviewFrom, setReviewFrom] = useState<number | null>(null);
  const reviewed = useBatches(gatedSend, view.connected && reviewFrom !== null, view.locale);
  const reviewing = reviewFrom !== null && !isRoasting(view.state);
  const askDay = !reviewing && !noDay && !summaryOpen && asksForDay(view, Date.now());

  const detailsOpen = summaryOpen && view.state === 'SUMMARY' && view.summary !== null;
  const { shown: toastShown, dismiss: dismissToast } = useToast(view.message);
  useHotkeys({ enabled: view.connected && !pinOpen && !changePinOpen && !resetOpen && !picking && voice.ask === null && tab === 'roast' && !askDay && !reviewing, mode: flow.mode, detailsOpen, onIntent: flowApi.intent });
  // A Charge or First Crack can take a form away while something is typed in it: say which batch lost it.
  const onDiscard = useCallback(
    (batch: string): void => notify(t(localeRef.current, 'web.edit.discarded', { id: shortBatchId(batch) }), 'error'),
    [notify],
  );

  const onError = useCallback((text: string): void => notify(text, 'error'), [notify]);

  const { locale } = view;
  const submitPrompt = (value: string, mailLanguage: Locale): void => {
    // Nothing can be sent now, and a submit would close the prompt: say so and keep the text. `x` still cancels.
    if (offline && value.trim().toLowerCase() !== 'x') return notify(t(locale, 'flow.notConnected'), 'error');
    flowApi.promptSubmit(value, mailLanguage);
  };
  // Notes log at once, with no dialog: the command goes out and only a failure says anything.
  const quick = (cmd: Command): Promise<boolean> => quickSend({ send: gatedSend, notify, offline, locale }, cmd);
  // True only when the note was recorded: the note box keeps its text otherwise.
  const addNote = (text: string): Promise<boolean> => {
    const cmd = noteCommand(text);
    return cmd === null ? Promise.resolve(false) : quick(cmd);
  };
  const endDay = (): void => {
    const from = dayStart(view.snapshot?.day?.at ?? null, Date.now());
    void quick({ cmd: 'day', action: 'end' }).then((ended) => {
      if (!ended) return;
      setReviewFrom(from);
      setTab('roast');
    });
  };
  const run = (id: Parameters<typeof flowApi.run>[0]): void => {
    if (offline) return notify(t(locale, 'flow.notConnected'), 'error');
    flowApi.run(id);
  };

  // Locked (or the first check still running): nothing of the app is rendered and nothing is connected. While a later
  // re-check runs (`rechecking`) the app stays on screen, offline, so a restarting server shows the reconnecting banner.
  if (lock.step !== 'open' && lock.step !== 'rechecking') {
    if (lock.step === 'checking') return <main className="lockpage" aria-busy="true" />;
    return <AppLockScreen locale={locale} reason={lock.reason} busy={lock.step === 'submitting'} onSubmit={(pin) => void lock.submit(pin)} />;
  }

  const detail = bridgeError ?? view.connectError;
  const device = (
    <>
    <DeviceCard
      locale={locale}
      operator={operator}
      pin={pin}
      connected={view.connected}
      appLocked={lock.enabled}
      onChangeOperator={openPicker}
      onSetPin={() => void gate.ensureUnlocked()}
      onChangePin={changePin.ask}
      onLock={lockNow}
      onSignOut={signOut}
    />
    <VoiceCard locale={locale} voice={voice} active={tab === 'settings'} />
    </>
  );
  // The roast screen is one screen high (what does not fit above its mark bar scrolls in place); the other tabs and Details
  // scroll as a page.
  const onRoast = tab === 'roast' && !detailsOpen && !askDay && !reviewing;
  const toast = <Toast message={toastShown} locale={locale} onDismiss={dismissToast} />;
  // On the roast screen the toast lies on the chart, under what the operator opens there; with a dialog open it must be seen
  // above the dialog instead ("not connected" after a send), so it is drawn outside the chart.
  const dialogOpen = (flow.mode === 'prompt' && flow.prompt !== null) || resetDialog.open || picking || voice.ask !== null || changePinOpen || pinAsk !== null;
  const toastOnChart = onRoast && !dialogOpen;
  return (
    <div className={onRoast ? 'app on-roast' : 'app'} ref={appRef}>
      <TopBar view={view} bridgeError={bridgeError} tab={tab} onTab={setTab} theme={theme} onTheme={chooseTheme} onLocale={chooseLanguage} detailsOpen={detailsOpen} voice={voice.status} onVoice={voice.press} flow={flow} onRun={run} onEndDay={endDay} />
      <div className="banners">
        {offline && (
          <div className="banner" role="alert">
            <strong>{t(locale, 'web.status.roastdDown')}</strong>
            {detail ? <span>{detail}</span> : null}
            <span>{t(locale, 'web.status.stale')}</span>
          </div>
        )}
        <WarningBanner locale={locale} warnings={view.warnings} />
        <LongBatchBanner locale={locale} minutes={longBatchMinutes(view)} />
        {view.snapshot?.setupComplete === false && (
          <SetupBanner locale={locale} onOpenSettings={tab === 'settings' ? null : () => setTab('settings')} />
        )}
      </div>
      {tab === 'roast' && reviewing ? (
        <DayReviewScreen
          view={view}
          batches={reviewed.items && batchesOf(reviewed.items, reviewFrom)}
          tokens={THEMES[theme]}
          send={gatedSend}
          notify={notify}
          onChanged={reviewed.reload}
          backLabel={t(locale, 'web.review.back')}
          onBack={() => void quick({ cmd: 'day', action: 'start' }).then((ok) => ok && setReviewFrom(null))}
          onDone={() => setReviewFrom(null)}
        />
      ) : tab === 'roast' && summaryOpen && view.state === 'SUMMARY' && view.summary !== null ? (
        <SummaryScreen view={view} summary={view.summary} tokens={THEMES[theme]} offline={offline} onRun={run} send={gatedSend} onBack={closeSummary} />
      ) : tab === 'roast' && askDay ? (
        <DayStartScreen view={view} offline={offline} operator={operator} onAskOperator={openPicker} send={gatedSend} onError={onError} onSkip={() => setNoDay(true)} />
      ) : tab === 'roast' ? (
        <RoastScreen view={view} flow={flow} tokens={THEMES[theme]} offline={offline} onRun={run} onAddNote={addNote} note={note} onNote={setNote} send={gatedSend} onDetails={showSummary} onDiscard={onDiscard} onError={onError} onCorrected={dismissToast} draft={draft} onDraft={setDraft} operator={operator} onAskOperator={openPicker} toast={toastOnChart ? toast : null} />
      ) : tab === 'batches' ? (
        <BatchesScreen view={view} send={gatedSend} notify={notify} tokens={THEMES[theme]} />
      ) : null}
      {/* Always mounted (hidden off its tab), so unsaved edits survive a switch to another tab. */}
      <SettingsScreen key={session} afterLock={afterLock} view={view} api={settingsApi} active={tab === 'settings'} send={gatedSend} notify={notify} onAskReset={resetDialog.ask} device={device} />
      {!toastOnChart && toast}
      {flow.mode === 'prompt' && flow.prompt && (
        <PromptDialog
          key={flow.prompt.kind}
          locale={locale}
          prompt={flow.prompt}
          error={flow.error}
          onSubmit={submitPrompt}
          onCancel={flowApi.promptCancel}
        />
      )}
      {resetDialog.open && (
        <ResetDialog locale={locale} busy={resetDialog.busy} error={resetDialog.error} onConfirm={() => void resetDialog.confirm()} onCancel={resetDialog.cancel} />
      )}
      {voice.ask && !picking && !pinAsk && <VoiceDialog locale={locale} voice={voice.ask} busy={voice.busy !== null} onAnswer={voice.answer} />}
      {picking && <OperatorDialog locale={locale} recent={recent} current={operator} onSave={saveOperator} onCancel={closePicker} />}
      {changePinOpen && (
        <PinDialog
          key={`change-${changePin.attempt}`}
          locale={locale}
          mode="change"
          error={changePin.error}
          busy={changePin.busy}
          onSubmit={(p, c, cur) => void changePin.submit(p, c, cur)}
          onCancel={changePin.cancel}
        />
      )}
      {pinAsk && (
        <PinDialog
          key={`${pinAsk.mode}-${pinAsk.attempt}`}
          locale={locale}
          mode={pinAsk.mode}
          error={pinAsk.error}
          busy={pinAsk.busy}
          onSubmit={(p, c) => void gate.submit(p, c)}
          onCancel={gate.cancel}
        />
      )}
    </div>
  );
}
