import { useEffect, useMemo, useRef, useState } from 'react';
import type { Result } from '@roast/core';
import type { ViewModel } from '@roast/client';
import { t } from '@roast/i18n';
import type { Command } from '@roast/protocol/browser';
import { BatchDetail } from '../components/BatchDetail';
import { BatchList } from '../components/BatchList';
import { useBatches } from '../review/useBatches';
import type { ThemeTokens } from '../theme/tokens';

export interface BatchesScreenProps {
  view: ViewModel;
  /** The gated send of the app: the e-mail command asks for the PIN first, every other command passes through. */
  send(c: Command): Promise<Result<unknown>>;
  notify(text: string, kind: 'info' | 'error'): void;
  tokens: ThemeTokens;
}

/**
 * Wide: the list (grouped by day, each day under its totals) beside the open batch. Narrow: the list, then the batch with
 * a Back button. The list is read when the tab opens and again after a weight is saved or the roast state changes.
 */
export function BatchesScreen({ view, send, notify, tokens }: BatchesScreenProps) {
  const { locale } = view;
  const { items, error, reload } = useBatches(send, view.connected, locale);
  const [selected, setSelected] = useState<string | null>(null);
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);

  // A batch started, dropped or aborted: the list (and the open batch, if it is that one) changed under us.
  const [tick, setTick] = useState(0);
  const lastState = useRef(view.state);
  useEffect(() => {
    if (lastState.current === view.state) return;
    lastState.current = view.state;
    setTick((n) => n + 1);
    reload();
  }, [view.state, reload]);

  const referenceId = view.snapshot?.overlay?.batchId ?? null;

  return (
    <div className={selected === null ? 'bt' : 'bt has-detail'}>
      <section className="bt-list" aria-label={t(locale, 'web.batches.title')}>
        <h2 className="bt-title">{t(locale, 'web.batches.title')}</h2>
        <div className="bt-scroll">
          {error !== null && (
            <div className="bt-err card" role="alert">
              <span>{error}</span>
              <button type="button" className="btn" onClick={reload}>
                {t(locale, 'web.batches.retry')}
              </button>
            </div>
          )}
          {items === null && error === null && <p className="bt-empty">{t(locale, 'list.loading')}</p>}
          {items !== null && items.length === 0 && error === null && <p className="bt-empty">{t(locale, 'list.empty')}</p>}
          {items !== null && items.length > 0 && (
            <BatchList items={items} locale={locale} timeZone={timeZone} selectedId={selected} referenceId={referenceId} onSelect={setSelected} />
          )}
        </div>
      </section>
      <section className="bt-detail">
        {selected === null ? (
          <div className="bt-pick card">{t(locale, 'web.batches.select')}</div>
        ) : (
          <BatchDetail
            batchId={selected}
            view={view}
            send={send}
            notify={notify}
            tokens={tokens}
            timeZone={timeZone}
            refreshTick={tick}
            onChanged={reload}
            onBack={() => setSelected(null)}
          />
        )}
      </section>
    </div>
  );
}
