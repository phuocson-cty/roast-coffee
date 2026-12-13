import { hostname } from 'node:os';
import { describe, expect, test } from 'vitest';
import { hostAllowed, parseAllowedHosts } from '../src/hostCheck.js';

describe('hostAllowed', () => {
  test.each([
    '127.0.0.1:8080',
    '127.0.0.1',
    '192.168.1.20:8080',
    'localhost:8080',
    'LOCALHOST',
    'raspberrypi.local:8080',
    'Roaster.LOCAL',
    '[::1]:8080',
    '[fe80::1]',
  ])('%s is allowed', (host) => {
    expect(hostAllowed(host, [])).toBe(true);
  });

  test('the machine host name is allowed in any case, with or without a port', () => {
    expect(hostAllowed(`${hostname()}:8080`, [])).toBe(true);
    expect(hostAllowed(hostname().toUpperCase(), [])).toBe(true);
  });

  test.each(['evil.example:8080', 'evil.example', 'local', 'evil.local.example.com', '127.0.0.1.evil.example', '300.1.1', '[evil]:80', ''])(
    '%s is refused',
    (host) => {
      expect(hostAllowed(host, [])).toBe(false);
    },
  );

  test('a missing Host header is refused', () => {
    expect(hostAllowed(undefined, [])).toBe(false);
  });

  test('a name in the extra list is allowed, in any case and with any port', () => {
    expect(hostAllowed('roaster.example.com:8080', ['roaster.example.com'])).toBe(true);
    expect(hostAllowed('ROASTER.example.com', ['Roaster.Example.com'])).toBe(true);
    expect(hostAllowed('other.example.com', ['roaster.example.com'])).toBe(false);
  });
});

describe('parseAllowedHosts', () => {
  test('splits on commas, trims, lower-cases and drops empty items', () => {
    expect(parseAllowedHosts(' A.example , ,b.example,')).toEqual(['a.example', 'b.example']);
    expect(parseAllowedHosts(undefined)).toEqual([]);
    expect(parseAllowedHosts('')).toEqual([]);
  });
});
