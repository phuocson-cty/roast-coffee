import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultSocketPath } from '@roast/protocol';
import { parseAllowedHosts } from './hostCheck.js';
import { VOICES_URL, type VoicePack } from './voicePacks.js';

export interface WebConfig {
  host: string;
  port: number;
  socketPath: string;
  staticDir: string;
  /** Extra names accepted in the `Host` header (lower-case), besides IPs, localhost, *.local and this machine's name. */
  allowedHosts: string[];
  /** Where the e-mail PIN's salted hash is kept. */
  pinFile: string;
  /** Where the downloaded voices are kept. */
  voicesDir: string;
  /** Where voices are downloaded from. */
  voicesUrl: string;
  /** The voices on offer (default: this version's catalog); a test sets its own. */
  voicePacks?: Readonly<Record<string, VoicePack>>;
  /** Most browser WebSockets open at once (default 16); a test sets a small number. */
  maxClients?: number;
  /** How often each browser is asked whether it is still there (default 30 s); a test sets a small number. */
  pingMs?: number;
  /** The whole-app PIN (ROAST_WEB_PIN, 4 to 64 characters); undefined = no login. Never log or echo it. */
  appPin?: string;
}

/**
 * ROAST_WEB_HOST (default 0.0.0.0 on the Pi, 127.0.0.1 on Windows), ROAST_WEB_PORT (8080), ROASTD_SOCKET (as roastd),
 * ROAST_WEB_STATIC (the built UI, `apps/roast-web-ui/dist` next to this package),
 * ROAST_WEB_ALLOWED_HOSTS (comma-separated extra host names the page may be opened by; none by default),
 * ROAST_WEB_PIN_FILE (the PIN hash; /var/lib/roast-web/pin.json on Linux, ~/.roast-web/pin.json elsewhere),
 * ROAST_WEB_VOICES_DIR (the downloaded voices; `voices` next to the PIN file),
 * ROAST_WEB_VOICES_URL (where voices are downloaded from, for a copy on the local network; this project's GitHub releases),
 * ROAST_WEB_PIN (optional whole-app PIN, 4 to 64 characters; unset or empty = the app is open as before).
 */
export function loadConfig(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): WebConfig {
  const rawPort = env.ROAST_WEB_PORT;
  const port = rawPort === undefined || rawPort === '' ? 8080 : Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`ROAST_WEB_PORT: "${rawPort}" is not an integer from 1 to 65535`);
  }
  const appPin = env.ROAST_WEB_PIN;
  if (appPin !== undefined && appPin !== '' && (appPin.length < 4 || appPin.length > 64)) {
    throw new Error('ROAST_WEB_PIN: must be 4 to 64 characters, or empty for no PIN'); // never the value itself
  }
  // <package>/src or <package>/dist -> <package> -> apps -> apps/roast-web-ui/dist
  const here = dirname(fileURLToPath(import.meta.url));
  const pinFile = env.ROAST_WEB_PIN_FILE || (platform === 'linux' ? '/var/lib/roast-web/pin.json' : join(homedir(), '.roast-web', 'pin.json'));
  return {
    host: env.ROAST_WEB_HOST || (platform === 'win32' ? '127.0.0.1' : '0.0.0.0'),
    port,
    socketPath: env.ROASTD_SOCKET || defaultSocketPath(),
    staticDir: env.ROAST_WEB_STATIC || resolve(here, '..', '..', 'roast-web-ui', 'dist'),
    allowedHosts: parseAllowedHosts(env.ROAST_WEB_ALLOWED_HOSTS),
    pinFile,
    voicesDir: env.ROAST_WEB_VOICES_DIR || join(dirname(pinFile), 'voices'),
    voicesUrl: (env.ROAST_WEB_VOICES_URL || VOICES_URL).replace(/\/+$/, ''),
    ...(appPin ? { appPin } : {}),
  };
}
