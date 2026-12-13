import type { BatchData } from '@roast/protocol';

/** Our own batch export: the whole batch, pretty-printed. */
export function batchJson(b: BatchData): string {
  return JSON.stringify(
    { format: 'roast-coffee/batch', version: 1, meta: b.meta, summary: b.summary, events: b.events, samples: b.samples },
    null,
    2,
  );
}
