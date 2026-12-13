import type { ViewModel } from '@roast/client';
import { phaseBands, type PhaseBand } from './phaseBands';

const COLOR: Record<PhaseBand['id'], string> = { drying: 'var(--dry)', maillard: 'var(--mai)', development: 'var(--dev)' };

/** Drying, Maillard and development as bands sized by their share of the roast; nothing drawn when idle (the slot keeps its height). */
export function PhaseBar({ view }: { view: ViewModel }) {
  const bands = phaseBands(view);
  if (bands.length === 0) return <div className="phase empty" aria-hidden="true" />;
  return (
    <div className="phase" role="img" aria-label={bands.map((b) => b.text).join(', ')}>
      {bands.map((b) => (
        // The running phase is never narrower than its text, so it can be read from its first second.
        <div key={b.id} style={{ flex: `${b.pct} 1 0px`, minWidth: b.current ? 'max-content' : 0, background: COLOR[b.id] }} title={b.text}>
          {b.current || b.pct >= 24 ? b.text : ''}
        </div>
      ))}
    </div>
  );
}
