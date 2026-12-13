import { describe, expect, it } from 'vitest';
import * as b from '../src/browser.js';
import type { ChannelInfo } from '../src/browser.js';

describe('browser-safe protocol entry', () => {
  it('exports the message helpers and the protocol version', () => {
    expect(typeof b.isEmailAddress).toBe('function');
    expect(typeof b.parseClientMessage).toBe('function');
    expect(b.PROTOCOL_VERSION).toBe(5);
    expect(b.PIN_GATED_COMMANDS.has('reset_settings')).toBe(true);
  });

  it('exports the channel type to the browser', () => {
    const channel: ChannelInfo = { name: 'CT', label: 'Chamber', chart: false };
    expect(channel.chart).toBe(false); // the import above is what tsc checks
  });

  it('does not export the node-only client, framing or path helpers', () => {
    expect('RoastdClient' in b).toBe(false);
    expect('defaultSocketPath' in b).toBe(false);
    expect('LineDecoder' in b).toBe(false);
  });
});
