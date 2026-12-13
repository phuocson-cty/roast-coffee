import type { ViewModel } from '@roast/client';
import { t } from '@roast/i18n';
import { cardCells, type CardCell } from './cards';

/** The readings: BT, time and RoR big; the others as one small line. Dimmed while the link is down: last values, not live ones. */
export function StatCards({ view, stale }: { view: ViewModel; stale: boolean }) {
  const cells = cardCells(view);
  const label = (c: CardCell) => (c.labelKey ? t(view.locale, c.labelKey) : c.label);
  // The line reads ET, the extra channels, then DTR.
  const small = cells.filter((c) => !c.big).sort((a, b) => Number(a.id === 'dtr') - Number(b.id === 'dtr'));
  return (
    <div className={stale ? 'cards stale' : 'cards'}>
      <div className="cards-big">
        {cells
          .filter((c) => c.big)
          .map((c) => (
            <div key={c.id} className="card stat" data-tone={c.tone}>
              <div className="lbl">
                {label(c)}
                {c.unit !== '' && <u> {c.unit}</u>}
              </div>
              <div className="num">{c.value}</div>
            </div>
          ))}
      </div>
      <div className="cards-small">
        {small.map((c) => (
            <span key={c.id} className="small-reading" data-tone={c.tone}>
              <span className="lbl">{label(c)}</span> <span className="num">{c.unit === '%' && c.value !== '—' ? `${c.value}%` : c.value}</span>
            </span>
        ))}
      </div>
    </div>
  );
}
