import { homedir } from 'node:os';
import { expect, test } from 'vitest';
import { loadConfig } from '../src/config.js';
import { VOICES_URL } from '../src/voicePacks.js';

test('linux defaults listen on all interfaces, port 8080', () => {
  const cfg = loadConfig({}, 'linux');
  expect(cfg.host).toBe('0.0.0.0');
  expect(cfg.port).toBe(8080);
  expect(cfg.staticDir.replaceAll('\\', '/')).toMatch(/apps\/roast-web-ui\/dist$/);
});

test('win32 defaults listen on loopback only', () => {
  expect(loadConfig({}, 'win32').host).toBe('127.0.0.1');
});

test('environment variables override the defaults', () => {
  const cfg = loadConfig(
    { ROAST_WEB_HOST: '10.0.0.5', ROAST_WEB_PORT: '9000', ROASTD_SOCKET: '/tmp/x.sock', ROAST_WEB_STATIC: '/srv/ui' },
    'linux',
  );
  expect(cfg).toEqual({
    host: '10.0.0.5',
    port: 9000,
    socketPath: '/tmp/x.sock',
    staticDir: '/srv/ui',
    allowedHosts: [],
    pinFile: '/var/lib/roast-web/pin.json',
    voicesDir: '/var/lib/roast-web/voices',
    voicesUrl: VOICES_URL,
  });
});

test('the PIN file is /var/lib/roast-web/pin.json on Linux, under the home folder elsewhere, and ROAST_WEB_PIN_FILE overrides it', () => {
  expect(loadConfig({}, 'linux').pinFile).toBe('/var/lib/roast-web/pin.json');
  expect(loadConfig({}, 'win32').pinFile.replaceAll('\\', '/')).toBe(`${homedir().replaceAll('\\', '/')}/.roast-web/pin.json`);
  expect(loadConfig({ ROAST_WEB_PIN_FILE: '/srv/pin.json' }, 'linux').pinFile).toBe('/srv/pin.json');
});

test.each(['0', '70000', '80.5', 'abc'])('port %s is refused', (port) => {
  expect(() => loadConfig({ ROAST_WEB_PORT: port }, 'linux')).toThrow(/^ROAST_WEB_PORT: /);
});

test('ROAST_WEB_PIN unset or empty leaves the app PIN off', () => {
  expect(loadConfig({}, 'linux').appPin).toBeUndefined();
  expect(loadConfig({ ROAST_WEB_PIN: '' }, 'linux').appPin).toBeUndefined();
});

test('ROAST_WEB_PIN of 4 to 64 characters is the app PIN', () => {
  expect(loadConfig({ ROAST_WEB_PIN: '1234' }, 'linux').appPin).toBe('1234');
  expect(loadConfig({ ROAST_WEB_PIN: 'x'.repeat(64) }, 'linux').appPin).toBe('x'.repeat(64));
});

test('a ROAST_WEB_PIN of 3 or 65 characters throws and the message never holds the value', () => {
  for (const pin of ['abc', 'q'.repeat(65)]) {
    let message = '';
    try {
      loadConfig({ ROAST_WEB_PIN: pin }, 'linux');
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toMatch(/^ROAST_WEB_PIN: /);
    expect(message).toMatch(/4 to 64/);
    expect(message).not.toContain(pin);
  }
});

test('ROAST_WEB_ALLOWED_HOSTS is a comma-separated list, empty by default', () => {
  expect(loadConfig({}, 'linux').allowedHosts).toEqual([]);
  expect(loadConfig({ ROAST_WEB_ALLOWED_HOSTS: 'Roaster.example.com, pi.lan' }, 'linux').allowedHosts).toEqual(['roaster.example.com', 'pi.lan']);
});
