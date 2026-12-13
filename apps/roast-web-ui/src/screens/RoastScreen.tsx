import { isRoasting } from '@roast/core';
import { useMemo, useRef, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { pillsFor, type FlowState, type PillId, type ViewModel } from '@roast/client';
import type { Result } from '@roast/core';
import { t } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { ActionBar } from '../components/ActionBar';
import { ChartPanel } from '../components/ChartPanel';
import { ChipArea } from '../components/ChipArea';
import { LastBatchStrip } from '../components/LastBatchStrip';
import { legendEntries } from '../components/legend';
import { NextBatchCard } from '../components/NextBatchCard';
import { NoteBox } from '../components/NoteBox';
import { PhaseBar } from '../components/PhaseBar';
import { StatCards } from '../components/StatCards';
import type { StartDraft } from '../app/startDraft';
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
  /** The next-batch card: what the operator changed since the last Charge, and how to change it. */
  draft: StartDraft;
  onDraft(d: StartDraft): void;
  /** Who roasts on this device ('' until chosen), and how to ask. */
  operator: string;
  onAskOperator(): void;
  /** The app's toast, shown over the top of the chart. */
  toast?: ReactNode;
}

/**
 * One screen for every device: the readings, the phase bar (after Drop the last-batch strip), the chart, the dock and the
 * mark bar at the bottom. The CSS alone chooses the layout (side by side, upright or phone), so turning a device remounts
 * nothing.
 */
export function RoastScreen({ view, flow, tokens, offline, onRun, onAddNote, note, onNote, send, onDetails, onDiscard, draft, onDraft, operator, onAskOperator, toast }: RoastScreenProps) {
  const { locale } = view;
  // Shown even while offline (dimmed), unlike the flow's own pills.
  const { pills, defaultIndex } = useMemo(() => pillsFor({ state: view.state, events: view.events }), [view.state, view.events]);
  const running = isRoasting(view.state);
  // After Drop the screen stays as it is: the strip takes the place of the phase bar, and the chart goes back to the live idle trace.
  const afterDrop = view.state === 'SUMMARY' && view.summary !== null;
  // The legend lies over the top of the chart and may wrap: the plot starts below it, whatever its height is.
  const legend = useRef<HTMLDivElement>(null);
  const legendHeight = useElementSize(legend).height;

  return (
    <div className={running ? 'tab running' : 'tab'}>
      {/* Everything above the mark bar. On a screen too short for it this scrolls, and the marks stay where they are. */}
      <div className="tab-body">
        <StatCards view={view} stale={offline} />
        {/* No box of its own: the strip and its edit panel are placed by the grid above. */}
        <div className="slot">
          {afterDrop && view.summary ? (
            <LastBatchStrip locale={locale} summary={view.summary} batch={view.batch} send={send} onDetails={onDetails} onDiscard={onDiscard} />
          ) : (
            <PhaseBar view={view} />
          )}
        </div>
        <div className="chartwrap">
          <ChartPanel view={view} tokens={tokens} live={view.state === 'SUMMARY'} padTop={legendHeight ? legendHeight + 8 : 0} />
          <div ref={legend} className="chart-legend">
            {legendEntries(running, view.events).map((e) => (
              <span key={e.id} className={`l-${e.id}`}>
                {e.labelKey ? t(locale, e.labelKey) : 'RoR'}
              </span>
            ))}
          </div>
          {toast}
        </div>
        {/* One fixed height per layout. The note box is the second child in every state, so it is never remounted. */}
        <div className="dock">
          {running ? (
            <ChipArea locale={locale} state={view.state} batch={view.batch} events={view.events} bt={view.live?.bt ?? null} send={send} onDiscard={onDiscard} />
          ) : (
            <NextBatchCard locale={locale} server={view.defaults} draft={draft} onDraft={onDraft} operator={operator} onAskOperator={onAskOperator} clockSynced={view.clockSynced} />
          )}
          <NoteBox locale={locale} active={running} enabled={!offline} text={note} onText={onNote} onAdd={onAddNote} />
        </div>
      </div>
      <ActionBar locale={locale} pills={pills} defaultIndex={defaultIndex} flow={flow} disabled={offline} onRun={onRun} />
    </div>
  );
}
