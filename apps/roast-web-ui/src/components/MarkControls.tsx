import { useEffect, useRef, useState } from 'react';
import { t, type Locale } from '@roast/i18n';
import { stepTo } from '../review/markEdit';

const STEPS = [-10, -1, 1, 10] as const;
/** The confirming press counts from 0.4 s to 5 s after the first, like Drop and Abort. */
const CONFIRM_FROM_MS = 400;
const CONFIRM_TO_MS = 5000;

/** Four buttons that move a mark by whole seconds. */
export function StepButtons({ locale, at, limits, onAt }: { locale: Locale; at: number; limits: { lo: number; hi: number }; onAt(t: number): void }) {
  return (
    <div className="mark-steps">
      {STEPS.map((by) => (
        <button key={by} type="button" className="btn num" aria-label={t(locale, by < 0 ? 'web.marks.earlier' : 'web.marks.later', { n: Math.abs(by) })} onClick={() => onAt(stepTo(at, by, limits))}>
          {by < 0 ? `−${-by}` : `+${by}`}
        </button>
      ))}
    </div>
  );
}

/** Takes a mark away on its second press. */
export function RemoveButton({ locale, disabled, onRemove, label }: { locale: Locale; disabled: boolean; onRemove(): void; label?: string }) {
  const [armed, setArmed] = useState(false);
  const armedAt = useRef(0);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), CONFIRM_TO_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  const press = (): void => {
    if (!armed) {
      armedAt.current = performance.now();
      return setArmed(true);
    }
    if (performance.now() - armedAt.current < CONFIRM_FROM_MS) return;
    setArmed(false);
    onRemove();
  };
  return (
    <button type="button" className={armed ? 'btn stop armed' : 'btn stop'} aria-pressed={armed} disabled={disabled} onClick={press}>
      {armed ? t(locale, 'web.marks.again') : (label ?? t(locale, 'web.marks.remove'))}
    </button>
  );
}
