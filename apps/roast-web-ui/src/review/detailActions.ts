import type { BatchMeta } from '@roast/core';

export interface DetailActions {
  /** Set the roasted weight (a batch that is still roasting has none yet). */
  weight: boolean;
  /** CSV, JSON and PNG downloads. */
  export: boolean;
  /** Use as (or clear) the shared reference curve; not for the live batch, which the overlay would draw on itself. */
  reference: boolean;
  /** `form`: the recipient form; `hint`: the mail is not set up, say so instead; `none`: only a dropped batch is e-mailed. */
  email: 'form' | 'hint' | 'none';
}

/** What the detail pane offers for a batch: the same rules the daemon enforces (`set_roasted_weight`, `email`). */
export function detailActions(meta: BatchMeta, emailReady: boolean): DetailActions {
  const finished = meta.status !== 'roasting';
  return {
    weight: finished,
    export: finished,
    reference: finished,
    email: meta.status === 'dropped' ? (emailReady ? 'form' : 'hint') : 'none',
  };
}
