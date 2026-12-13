import { expect, test } from 'vitest';
import { restartNoticeKey, restartNotice } from '../src/settings/restart';

test('nothing to restart is a plain save, in any state', () => {
  for (const state of ['IDLE', 'ROASTING', 'DEVELOPMENT', 'SUMMARY'] as const) {
    expect(restartNotice({ restartRequired: false }, state), state).toBe('saved');
  }
});

test('a restart during a roast waits until the roast ends', () => {
  expect(restartNotice({ restartRequired: true }, 'ROASTING')).toBe('afterRoast');
  expect(restartNotice({ restartRequired: true }, 'DEVELOPMENT')).toBe('afterRoast');
});

test('a restart between roasts happens now', () => {
  expect(restartNotice({ restartRequired: true }, 'IDLE')).toBe('restarting');
  expect(restartNotice({ restartRequired: true }, 'SUMMARY')).toBe('restarting');
});

test('the notices map to the onb messages', () => {
  expect(restartNoticeKey('saved')).toBe('onb.saved');
  expect(restartNoticeKey('restarting')).toBe('onb.restarting');
  expect(restartNoticeKey('afterRoast')).toBe('onb.restartAfterRoast');
});
