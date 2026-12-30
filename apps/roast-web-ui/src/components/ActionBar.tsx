import { fmt, type FlowState, type Pill, type PillId } from '@roast/client';
import type { MarkType } from '@roast/core';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { markName, PILL_MARK } from '../review/markEdit';

export interface ActionBarProps {
  locale: Locale;
  /** The six mark slots in order (`pillsFor`). */
  pills: Pill[];
  /** The next expected slot: it gets the accent fill. */
  defaultIndex: number;
  flow: FlowState;
  /** No link to roastd, or the bridge says it cannot reach it. A press still lands (App says so), but runs nothing. */
  disabled: boolean;
  onRun(id: PillId): void;
  /** While a batch roasts: a mark already made opens its correction. */
  onEdit?(type: MarkType): void;
  editing?: MarkType | null;
  /** When the beans were seen to leave: the time Drop will take. */
  leftAt?: number | null;
}

/**
 * The mark bar: six buttons, always in the same order (Charge, TP, Dry, FC, SC, Drop) and the same place at the bottom of
 * the screen. Only the flags change between states, so a button never moves. The next expected mark has the accent fill (the
 * only one on the screen); a mark that cannot be pressed now is quiet; a mark already made is tinted and shows its time,
 * and while the batch roasts it has a small pencil: a tap on it opens its correction.
 */
export function ActionBar({ locale, pills, defaultIndex, flow, disabled, onRun, onEdit, editing = null, leftAt = null }: ActionBarProps) {
  const armedPill = flow.mode === 'confirm' ? flow.armed?.pill : undefined;
  return (
    <div className="actions">
      <div className="marks">
        {pills.map((p, i) => {
          const armed = armedPill === p.id;
          const mark = onEdit && p.done && !p.enabled ? PILL_MARK[p.id] : undefined;
          const cls = [
            'btn',
            i === defaultIndex && p.enabled ? 'main' : '',
            p.id === 'drop' ? 'stop' : '',
            p.done ? 'done' : '',
            !p.enabled ? 'dim' : '',
            armed ? 'armed' : '',
            mark !== undefined && mark === editing ? 'editing' : '',
            disabled ? 'off' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={p.id}
              type="button"
              className={cls}
              data-slot={p.id}
              aria-disabled={disabled || (!p.enabled && !mark) || undefined}
              aria-label={mark ? `${t(locale, 'web.marks.edit', { mark: markName(locale, mark) })}, ${fmt.elapsed(p.at)}` : undefined}
              aria-expanded={mark ? mark === editing : undefined}
              aria-pressed={p.confirm ? armed : undefined}
              onClick={() => {
                if (p.enabled) onRun(p.id);
                else if (mark) onEdit?.(mark);
              }}
            >
              <span>{t(locale, `web.pill.${p.id}` as MessageKey)}</span>
              {/* Says that a tap corrects this mark. */}
              {mark && (
                <span className="mark-pen" aria-hidden="true">
                  ✎
                </span>
              )}
              {armed ? <small>{t(locale, 'web.confirm.again')}</small> : p.done && p.at !== null ? <small className="num">{fmt.elapsed(p.at)}</small> : p.id === 'drop' && p.enabled && leftAt !== null ? <small className="num">{fmt.elapsed(leftAt)}</small> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
