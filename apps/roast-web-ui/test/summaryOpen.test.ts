import { describe, expect, test } from 'vitest';
import { closedSummary, isSummaryOpen, openSummary } from '../src/app/summaryOpen';

describe('summaryOpen', () => {
  test('Drop and a restored summary leave it closed: nothing opens it but Details', () => {
    expect(isSummaryOpen(closedSummary, 'PS-1')).toBe(false);
    expect(isSummaryOpen(closedSummary, null)).toBe(false);
  });

  test('Details opens it for the current batch', () => {
    expect(isSummaryOpen(openSummary('PS-1'), 'PS-1')).toBe(true);
  });

  test('a change of batch id (or no batch) closes it', () => {
    const open = openSummary('PS-1');
    expect(isSummaryOpen(open, 'PS-2')).toBe(false);
    expect(isSummaryOpen(open, null)).toBe(false);
  });

  test('Back closes it', () => {
    let state = openSummary('PS-1');
    expect(isSummaryOpen(state, 'PS-1')).toBe(true);
    state = closedSummary; // what Back sets
    expect(isSummaryOpen(state, 'PS-1')).toBe(false);
  });

  test('Details without a batch opens nothing', () => {
    expect(isSummaryOpen(openSummary(null), null)).toBe(false);
  });
});
