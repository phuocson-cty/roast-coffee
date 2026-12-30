import { curveAt, isRoasting, markLimits, type MarkType, type RoastEvent } from '@roast/core';
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { pillsFor, type FlowState, type PillId, type ViewModel } from '@roast/client';
import type { Result } from '@roast/core';
import { t } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { ActionBar } from '../components/ActionBar';
import { ChangeoverPanel } from '../components/ChangeoverPanel';
import { ChartPanel } from '../components/ChartPanel';
import { ChipArea } from '../components/ChipArea';
import { LastBatchStrip } from '../components/LastBatchStrip';
import { legendEntries } from '../components/legend';
import { MarkPanel } from '../components/MarkDock';
import { NextBatchCard } from '../components/NextBatchCard';
import { NoteBox } from '../components/NoteBox';
import { PlanRow } from '../components/PlanRow';
import { PhaseBar } from '../components/PhaseBar';
import { StatCards } from '../components/StatCards';
import type { StartDraft } from '../app/startDraft';
import { EDIT_SEC, markName, markPoint, NOTICE_SEC, previewEvents, recentMark } from '../review/markEdit';
import type { ThemeTokens } from '../theme/tokens';
import { useElementSize } from '../useElementSize';

export interface RoastScreenProps {
  view: ViewModel;
  flow: FlowState;
  tokens: ThemeTokens;
  /** No live link to roastd (socket down, or the bridge cannot reach it). */
  offline: boolean;
  onRun(id: PillId): void;
  /** Logs a note on the running batch (no dialog); resolves true when it was recorded. */
  onAddNote(text: string): Promise<boolean>;
  /** The note typed and not yet sent (the app holds it, so it outlives this screen). */
  note: string;
  onNote: Dispatch<SetStateAction<string>>;
  /** The app's gated send; the last-batch strip sends the roasted weight with it. */
  send(c: Command): Promise<Result<unknown>>;
  /** Opens the full summary of the batch just dropped. */
  onDetails(): void;
  /** A form of that batch went off the screen with unsaved typing in it: the app says so. */
  onDiscard(batchId: string): void;
  /** Says what went wrong (the app's toast). */
  onError(text: string): void;
  /** A mark was corrected: a toast that still announces it as it was is out of date. */
  onCorrected?(): void;
  /** The next-batch card: what the operator changed since the last Charge, and how to change it. */
  draft: StartDraft;
  onDraft(d: StartDraft): void;
  /** Who roasts on this device ('' until chosen), and how to ask. */
  operator: string;
  onAskOperator(): void;
  /** The app's toast, shown over the top of the chart. */
  toast?: ReactNode;
}

/** A tap this soon after a mark was made is the end of a double tap, not a wish to correct it. */
const JUST_MADE_MS = 1000;

/**
 * One screen for every device: the readings, the phase bar (after Drop the last-batch strip), the chart, the dock and the
 * mark bar at the bottom. The CSS alone chooses the layout (side by side, upright or phone), so turning a device remounts
 * nothing.
 */
export function RoastScreen({ view, flow, tokens, offline, onRun, onAddNote, note, onNote, send, onDetails, onDiscard, onError, onCorrected, draft, onDraft, operator, onAskOperator, toast }: RoastScreenProps) {
  const { locale } = view;
  // Shown even while offline (dimmed), unlike the flow's own pills.
  const { pills, defaultIndex } = useMemo(() => pillsFor({ state: view.state, events: view.events }), [view.state, view.events]);
  const running = isRoasting(view.state);

  // ---- correcting a mark of the running batch ----
  const batchId = running ? (view.batch?.id ?? null) : null;
  const [editing, setEditing] = useState<{ batchId: string; type: MarkType; at: number; fresh: boolean } | null>(null);
  const [said, setSaid] = useState<{ batchId: string; text: string; at: number } | null>(null);
  const nowT = view.nowT ?? 0;
  const isMark = (type: MarkType) => (e: RoastEvent): e is RoastEvent & { type: MarkType } => e.type === type;
  // Taken back on another screen, or a new batch: nothing is left to correct.
  const edited = editing !== null && editing.batchId === batchId ? view.events.find(isMark(editing.type)) : undefined;
  const at = editing?.at ?? 0;
  const activeMark = edited?.type ?? null;
  const shown = useMemo((): ViewModel => {
    if (activeMark === null) return view;
    const events = previewEvents({ events: view.events, samples: view.samples, endT: nowT }, activeMark, at, view.snapshot?.dryEndC ?? null, true);
    const fc = events.find((e) => e.type === 'FC');
    return { ...view, events, dtr: fc && nowT > 0 ? ((nowT - fc.t) / nowT) * 100 : null };
  }, [view, activeMark, at, nowT]);

  const madeKey = view.events.map((e) => e.type).join();
  const madeAt = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    madeAt.current = performance.now();
  }, [madeKey]);
  const edit = (type: MarkType): void => {
    const mark = view.events.find(isMark(type));
    if (!mark || batchId === null || activeMark === type || performance.now() - madeAt.current < JUST_MADE_MS) return;
    setEditing({ batchId, type, at: mark.t, fresh: false });
  };
  const closeEdit = useCallback(() => setEditing(null), []);
  const say = (text: string): void => {
    onCorrected?.();
    if (batchId !== null) setSaid({ batchId, text, at: nowT });
  };
  const run = (id: PillId): void => {
    if (id !== 'drop') setEditing(null); // the first press of Drop leaves things as they are
    onRun(id);
  };
  const recent = running ? recentMark(view.events, view.nowT) : null;
  // A mark that was not there before opens the frame (one that only moved does not), whichever screen or key it came from.
  const seen = useRef<{ batchId: string; types: Set<string> } | null>(null);
  useEffect(() => {
    const before = seen.current?.batchId === batchId ? seen.current?.types : undefined;
    seen.current = batchId === null ? null : { batchId, types: new Set(view.events.map((e) => e.type)) };
    if (batchId !== null && recent && !before?.has(recent.type)) setEditing({ batchId, type: recent.type, at: recent.t, fresh: true });
    // `recent` is made anew on every tick; only new events can bring a new mark.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchId, view.events]);
  // It goes away by itself; every touch in it (a new `editing`) starts the time over.
  const expire = useRef(() => {});
  expire.current = () => {
    if (edited && at !== edited.t) say(t(locale, 'web.marks.expired', { mark: markName(locale, edited.type), point: markPoint(locale, edited) }));
    closeEdit();
  };
  useEffect(() => {
    if (editing === null) return;
    const timer = setTimeout(() => expire.current(), EDIT_SEC * 1000);
    return () => clearTimeout(timer);
  }, [editing]);
  const saidNow = said !== null && said.batchId === batchId && nowT - said.at <= NOTICE_SEC ? said.text : null;

  // Between two batches, as roastd saw it: the beans that left end the roast, on screen as well, and the marks show where.
  const change = running ? (view.snapshot?.changeover ?? null) : null;
  const leftAt = change?.kind === 'out' ? change.t : null;
  const phaseView = leftAt === null ? shown : { ...shown, nowT: leftAt };
  const chartView = useMemo((): ViewModel => {
    if (change === null) return shown;
    const [at, bt] = change.kind === 'out' ? [change.t, change.bt] : [change.dropT - change.chargeT, change.dropBt];
    return { ...shown, events: [...shown.events, { type: 'DROP', t: at, bt, et: null, source: 'auto' }] };
  }, [shown, change]);

  // A roast day, or a plan: the next batch is picked from it. It takes the place of the card, and of the questions about this one.
  const { plan, day, recentCoffees } = view.snapshot ?? {};
  const planned = plan !== undefined && (!!day || plan.items.some((i) => i.left > 0));

  // After Drop the screen stays as it is: the strip takes the place of the phase bar, and the chart goes back to the live idle trace.
  const afterDrop = view.state === 'SUMMARY' && view.summary !== null;
  // The legend lies over the top of the chart and may wrap: the plot starts below it, whatever its height is.
  const legend = useRef<HTMLDivElement>(null);
  const legendHeight = useElementSize(legend).height;

  return (
    <div className={running ? 'tab running' : 'tab'}>
      {/* Everything above the mark bar. On a screen too short for it this scrolls, and the marks stay where they are. */}
      <div className="tab-body">
        <StatCards view={shown} stale={offline} />
        {/* No box of its own: the strip and its edit panel are placed by the grid above. */}
        <div className="slot">
          {afterDrop && view.summary ? (
            <LastBatchStrip locale={locale} summary={view.summary} batch={view.batch} send={send} onDetails={onDetails} onDiscard={onDiscard} />
          ) : (
            <PhaseBar view={phaseView} />
          )}
        </div>
        <div className="chartwrap">
          <ChartPanel view={chartView} activeMark={activeMark} tokens={tokens} live={view.state === 'SUMMARY'} padTop={legendHeight ? legendHeight + 8 : 0} />
          <div ref={legend} className="chart-legend">
            {legendEntries(running, view.events).map((e) => (
              <span key={e.id} className={`l-${e.id}`}>
                {e.labelKey ? t(locale, e.labelKey) : 'RoR'}
              </span>
            ))}
          </div>
          <NoteBox locale={locale} active={running} enabled={!offline} text={note} onText={onNote} onAdd={onAddNote} />
          {toast}
        </div>
        {/* While a batch runs it is there only when it has something to show; the chart has its place otherwise. */}
        <div className="dock">
          {running ? (
            // The question stays mounted under the notice: an editor opened from it keeps what was typed.
            <div className={saidNow !== null ? 'dock-main noticed' : 'dock-main'}>
              {!planned && <ChipArea locale={locale} state={view.state} batch={view.batch} events={view.events} bt={view.live?.bt ?? null} send={send} onDiscard={onDiscard} />}
              {saidNow !== null && (
                <div className="mark-notice" role="status">
                  {saidNow}
                </div>
              )}
            </div>
          ) : planned ? null : (
            <NextBatchCard locale={locale} server={view.defaults} draft={draft} onDraft={onDraft} operator={operator} onAskOperator={onAskOperator} clockSynced={view.clockSynced} />
          )}
        </div>
        {!edited && (change !== null || planned) && (
          <div className="under">
            {change !== null && batchId !== null && (
              <ChangeoverPanel key={`${batchId}-${change.kind}`} locale={locale} seen={change} batchId={batchId} samples={view.samples} enabled={!offline} send={send} onError={onError} />
            )}
            {planned && <PlanRow locale={locale} items={plan.items} nextId={plan.nextId} recent={recentCoffees ?? []} fallback={view.defaults} enabled={!offline} send={send} onError={onError} />}
          </div>
        )}
        {/* Over the dock, which it hides while it is there. */}
        {edited && batchId !== null && (
          <MarkPanel
            key={edited.type}
            locale={locale}
            batchId={batchId}
            mark={edited}
            at={at}
            bt={at === edited.t ? edited.bt : curveAt(view.samples, at).bt}
            limits={markLimits({ events: view.events, endT: nowT }, edited.type)}
            enabled={!offline}
            fresh={editing?.fresh ?? false}
            ownsEscape={flow.mode !== 'confirm'}
            send={send}
            onAt={(to) => setEditing({ batchId, type: edited.type, at: to, fresh: editing?.fresh ?? false })}
            onClose={closeEdit}
            onSaid={say}
            onError={onError}
          />
        )}
      </div>
      <ActionBar locale={locale} pills={pills} defaultIndex={defaultIndex} flow={flow} disabled={offline} onRun={run} onEdit={running ? edit : undefined} editing={activeMark} leftAt={leftAt} />
    </div>
  );
}
