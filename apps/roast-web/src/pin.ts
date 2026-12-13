import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type PinResult = { ok: true } | { ok: false; reason: 'invalid_pin' | 'wrong_pin' | 'locked_out' | 'already_set' };

const PIN_PATTERN = /^\d{4,8}$/;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 30_000;

interface Stored {
  salt: Buffer;
  hash: Buffer;
}

function derive(pin: string, salt: Buffer): Buffer {
  return scryptSync(pin, salt, HASH_BYTES);
}

/**
 * The PIN that unlocks the settings and e-mail commands on the web screen. Only a salted scrypt hash is stored. The failure count and the
 * lock-out live in memory and are shared by every browser connection (one roastery on one LAN); a restart clears them.
 * `now` is injectable so a test can move the clock.
 */
export class PinStore {
  private failures = 0;
  private lockedUntil = 0;
  private gen = 0;

  constructor(
    private readonly file: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** Starts at 0 and rises by one on every successful `set`; a connection is unlocked only for the generation it proved. */
  get generation(): number {
    return this.gen;
  }

  isSet(): boolean {
    return this.read() !== null;
  }

  /**
   * Stores a new PIN. When one exists, `current` must be given and right (a wrong one counts as a failed attempt).
   * Throws only when the file cannot be written; the message never contains the PIN.
   */
  set(pin: string, current?: string): PinResult {
    if (typeof pin !== 'string' || !PIN_PATTERN.test(pin)) return { ok: false, reason: 'invalid_pin' };
    if (this.read() !== null) {
      if (current === undefined) return { ok: false, reason: 'already_set' };
      const checked = this.verify(current);
      if (!checked.ok) return checked;
    }
    const salt = randomBytes(SALT_BYTES);
    this.write({ v: 1, salt: salt.toString('hex'), hash: derive(pin, salt).toString('hex') });
    this.gen += 1;
    return { ok: true };
  }

  verify(pin: string): PinResult {
    if (this.now() < this.lockedUntil) return { ok: false, reason: 'locked_out' };
    const stored = this.read();
    if (stored === null || typeof pin !== 'string' || !PIN_PATTERN.test(pin)) return { ok: false, reason: 'wrong_pin' };
    if (timingSafeEqual(derive(pin, stored.salt), stored.hash)) {
      this.failures = 0;
      return { ok: true };
    }
    if (++this.failures >= MAX_FAILURES) {
      this.failures = 0;
      this.lockedUntil = this.now() + LOCKOUT_MS;
    }
    return { ok: false, reason: 'wrong_pin' };
  }

  /** The stored salt and hash, or null when the file is missing, unreadable or not ours. */
  private read(): Stored | null {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.file, 'utf8'));
      if (typeof raw !== 'object' || raw === null) return null;
      const { v, salt, hash } = raw as { v?: unknown; salt?: unknown; hash?: unknown };
      if (v !== 1 || typeof salt !== 'string' || typeof hash !== 'string') return null;
      if (!/^[0-9a-f]{32}$/.test(salt) || !/^[0-9a-f]{64}$/.test(hash)) return null;
      return { salt: Buffer.from(salt, 'hex'), hash: Buffer.from(hash, 'hex') };
    } catch {
      return null;
    }
  }

  /** Writes to a temp file next to the target and renames it over, so a crash never leaves half a file. */
  private write(content: { v: 1; salt: string; hash: string }): void {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(content), { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch (err) {
      rmSync(tmp, { force: true });
      throw err;
    }
  }
}
