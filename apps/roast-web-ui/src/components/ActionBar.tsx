import { fmt, type FlowState, type Pill, type PillId } from '@roast/client';
import { t, type Locale, type MessageKey } from '@roast/i18n';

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
}

/**
 * The mark bar: six buttons, always in the same order (Charge, TP, Dry, FC, SC, Drop) and the same place at the bottom of
 * the screen. Only the flags change between states, so a button never moves. The next expected mark has the accent fill (the
 * only one on the screen); a mark that cannot be pressed now is quiet; a mark already made is tinted and shows its time.
 */
export function ActionBar({ locale, pills, defaultIndex, flow, disabled, onRun }: ActionBarProps) {
  const armedPill = flow.mode === 'confirm' ? flow.armed?.pill : undefined;
  return (
    <div className="actions">
      <div className="marks">
        {pills.map((p, i) => {
          const armed = armedPill === p.id;
          const cls = [
            'btn',
            i === defaultIndex && p.enabled ? 'main' : '',
            p.id === 'drop' ? 'stop' : '',
            p.done ? 'done' : '',
            !p.enabled ? 'dim' : '',
            armed ? 'armed' : '',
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
              aria-disabled={disabled || !p.enabled || undefined}
              aria-pressed={p.confirm ? armed : undefined}
              onClick={() => {
                if (p.enabled) onRun(p.id);
              }}
            >
              <span>{t(locale, `web.pill.${p.id}` as MessageKey)}</span>
              {armed ? <small>{t(locale, 'web.confirm.again')}</small> : p.done && p.at !== null ? <small className="num">{fmt.elapsed(p.at)}</small> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
