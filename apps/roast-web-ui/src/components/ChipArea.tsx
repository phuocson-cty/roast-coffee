import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { chipsFor, type ChipId } from '@roast/client';
import type { BatchMeta, Result, RoastEvent, SessionState, Species } from '@roast/core';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { browserChipStorage, loadConfirmed, saveConfirmed, type ChipStorage } from '../app/chipState';
import { useDiscardWarning } from '../app/useDiscardWarning';
import { saveBatchFields } from '../review/batchEdit';
import { fieldsDirty, warnsOnDiscard } from '../review/discard';
import { formatKgInput } from '../review/weightInput';
import { BatchFields } from './BatchFields';

export interface ChipAreaProps {
  locale: Locale;
  state: SessionState;
  batch: BatchMeta | null;
  events: RoastEvent[];
  /** The bean temperature now; null when there is no reading. */
  bt: number | null;
  /** The app's send; the one command the chips send is `update_batch`. */
  send(c: Command): Promise<Result<unknown>>;
  /** An open editor went away (First Crack, the heat, the other chip) with unsaved typing in it. */
  onDiscard?(batchId: string): void;
  /** Where the answered chips are remembered (tests pass their own). */
  storage?: ChipStorage;
}

const SPECIES_LABEL: Record<Species, MessageKey> = {
  robusta: 'web.species.robusta',
  arabica: 'web.species.arabica',
  liberica: 'web.species.liberica',
};

/**
 * The question that waits, in the dock: one at a time (the first of `chipsFor`; the next appears once it is answered). The dock
 * takes its height from the chart only while it has something to show (the CSS), and the mark bar never moves; the editor opens upward over the chart, out of the layout. A chip
 * appears without taking focus and without a sound, and nothing is recorded until the operator taps a button. Chips come and
 * go with `chipsFor` (after TP, before FC, below QUIET_BT_C). Made anew for each batch, so its answers start from what that
 * batch remembers.
 */
export function ChipArea(props: ChipAreaProps) {
  return <ChipsOfBatch key={props.batch?.id ?? 'none'} {...props} />;
}

function ChipsOfBatch({ locale, state, batch, events, bt, send, storage, onDiscard }: ChipAreaProps) {
  const batchId = batch?.id ?? null;
  const store = useRef(storage ?? browserChipStorage()).current;
  const [confirmed, setConfirmed] = useState<ReadonlySet<ChipId>>(() => (batchId === null ? new Set() : loadConfirmed(store, batchId)));
  const [editing, setEditing] = useState<ChipId | null>(null);
  // The editor the operator closed (Cancel, Esc, Save): the only way one goes away without a warning about its typing.
  const closedRef = useRef<ChipId | null>(null);

  const confirm = (id: ChipId): void => {
    const next = new Set(confirmed).add(id);
    setConfirmed(next);
    setEditing(null);
    if (batchId !== null) saveConfirmed(store, batchId, next);
  };

  const shown = chipsFor({ state, batch, events, bt, confirmed }).slice(0, 1);

  return (
    <div className="chips">
      {batch !== null &&
        shown.map((id) => {
          const common = {
            locale,
            batch,
            editing: editing === id,
            send,
            onYes: () => confirm(id),
            onChange: () => {
              closedRef.current = null;
              setEditing(id);
            },
            onCancel: () => {
              closedRef.current = id;
              setEditing(null);
            },
            onSaved: () => {
              closedRef.current = id;
              confirm(id);
            },
            onDiscard,
            closed: () => closedRef.current === id,
          };
          return id === 'material' ? <MaterialChip key={id} {...common} /> : <KgChip key={id} {...common} />;
        })}
    </div>
  );
}

interface ChipProps {
  locale: Locale;
  batch: BatchMeta;
  editing: boolean;
  send(c: Command): Promise<Result<unknown>>;
  onYes(): void;
  onChange(): void;
  onCancel(): void;
  onSaved(): void;
  onDiscard: ChipAreaProps['onDiscard'];
  closed(): boolean;
}

function Buttons({ locale, onYes, onChange }: Pick<ChipProps, 'locale' | 'onYes' | 'onChange'>) {
  return (
    <div className="chip-btns">
      <button type="button" className="btn primary" onClick={onYes}>
        {t(locale, 'web.chip.yes')}
      </button>
      <button type="button" className="btn" onClick={onChange}>
        {t(locale, 'web.chip.change')}
      </button>
    </div>
  );
}

function MaterialChip({ locale, batch, editing, send, onYes, onChange, onCancel, onSaved, onDiscard, closed }: ChipProps) {
  const species = batch.species ?? null;
  const name = [species ? t(locale, SPECIES_LABEL[species]) : '', batch.lot].filter((p) => p !== '').join(' · ');
  return (
    <div className="chip" data-chip="material">
      <div className="chip-q">{t(locale, 'web.chip.material')}</div>
      {editing ? (
        <div className="chip-pop">
          <BatchFields locale={locale} batchId={batch.id} species={species} lot={batch.lot} weightKg={batch.weightKg} send={send} onSaved={onSaved} onCancel={onCancel} onDiscard={onDiscard} closed={closed} />
        </div>
      ) : (
        <>
          <div className="chip-a" title={name}>{name}</div>
          <Buttons locale={locale} onYes={onYes} onChange={onChange} />
        </>
      )}
    </div>
  );
}

function KgChip({ locale, batch, editing, send, onYes, onChange, onCancel, onSaved, onDiscard, closed }: ChipProps) {
  return (
    <div className="chip" data-chip="kg">
      <div className="chip-q">{t(locale, 'web.chip.kg')}</div>
      {editing ? (
        <div className="chip-pop">
          <KgEditor locale={locale} batch={batch} send={send} onSaved={onSaved} onCancel={onCancel} onDiscard={onDiscard} closed={closed} />
        </div>
      ) : (
        <>
          <div className="chip-a num">{formatKgInput(locale, batch.weightKg)} kg</div>
          <Buttons locale={locale} onYes={onYes} onChange={onChange} />
        </>
      )}
    </div>
  );
}

/** The green weight, typed: Save sends `update_batch` with it (nothing is sent when it did not change). */
function KgEditor({
  locale,
  batch,
  send,
  onSaved,
  onCancel,
  onDiscard,
  closed,
}: Pick<ChipProps, 'locale' | 'batch' | 'send' | 'onSaved' | 'onCancel' | 'onDiscard' | 'closed'>) {
  const id = useId();
  // Measured from what the editor opened with: a Save never puts back a weight another device changed meanwhile.
  const [openedKg] = useState(batch.weightKg);
  const [text, setText] = useState(() => formatKgInput(locale, openedKg));
  const species = batch.species ?? null;
  const draft = { species, lot: batch.lot, weight: text };
  const opened = { species, lot: batch.lot, weightKg: openedKg };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const discarded = (): void => onDiscard?.(batch.id);
  useDiscardWarning(() => ({ dirty: fieldsDirty(draft, opened), saving: busyRef.current, closed: closed() }), discarded);

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    void saveBatchFields(send, batch.id, draft, opened, {
      lotRequired: t(locale, 'flow.lotRequired'),
      invalidNumber: t(locale, 'prompt.invalidNumber'),
      failed: (r) => errorText(locale, r),
    }).then((saved) => {
      busyRef.current = false;
      // Saved, or nothing changed: either way the number on screen is the answer.
      if (saved.ok) onSaved();
      if (!alive.current) {
        if (!saved.ok && warnsOnDiscard({ dirty: true, saving: false, closed: closed() })) discarded();
        return;
      }
      setBusy(false);
      if (!saved.ok) setError(saved.error);
    });
  };

  // The roast screen's letter shortcuts and its Esc must not fire from this form.
  const onKeyDown = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <form className="chip-edit" onSubmit={submit} onKeyDown={onKeyDown} noValidate>
      <label className="lbl" htmlFor={id}>
        {t(locale, 'web.edit.weight')}
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={text}
        maxLength={8}
        autoComplete="off"
        aria-invalid={error !== null}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
      />
      {error !== null && (
        <p className="bfields-err" role="alert">
          {error}
        </p>
      )}
      <div className="chip-btns">
        <button type="submit" className="btn primary" disabled={busy}>
          {t(locale, 'web.edit.save')}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t(locale, 'web.edit.cancel')}
        </button>
      </div>
    </form>
  );
}
