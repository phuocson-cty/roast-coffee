/**
 * Whether the full summary (the strip's Details) is open. It belongs to the batch that was current when Details was pressed:
 * it is derived from the current batch id, so a new batch (or none) reads as closed with no effect lagging behind a render.
 * Drop, and a summary restored after a restart, never open it: only `openSummary` does.
 */
export interface SummaryOpen {
  open: boolean;
  batchId: string | null;
}

export const closedSummary: SummaryOpen = { open: false, batchId: null };

export function openSummary(batchId: string | null): SummaryOpen {
  return { open: true, batchId };
}

export function isSummaryOpen(s: SummaryOpen, currentBatchId: string | null): boolean {
  return s.open && s.batchId !== null && s.batchId === currentBatchId;
}
