import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Reading } from '@roast/core';
import type { MachineProfile, RoasterDriver } from '@roast/drivers';
import type { Clock } from '../src/clock.js';

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

/**
 * Manual clock: timers fire only inside advance(), in due order, with microtasks flushed after each. Assigning `current`
 * is a clock correction: it moves the wall time only, never the monotonic time the timers run on.
 */
export class FakeClock implements Clock {
  private timers = new Map<number, { due: number; fn: () => void }>();
  private seq = 0;
  private mono = 0;
  constructor(public current = 1_000_000) {}
  now(): number {
    return this.current;
  }
  monotonic(): number {
    return this.mono;
  }
  setTimeout(fn: () => void, ms: number): unknown {
    const id = ++this.seq;
    this.timers.set(id, { due: this.mono + Math.max(0, ms), fn });
    return id;
  }
  clearTimeout(h: unknown): void {
    this.timers.delete(h as number);
  }
  async advance(ms: number): Promise<void> {
    const target = this.mono + ms;
    for (;;) {
      let next: [number, { due: number; fn: () => void }] | undefined;
      for (const entry of this.timers) if (entry[1].due <= target && (!next || entry[1].due < next[1].due)) next = entry;
      if (!next) break;
      this.timers.delete(next[0]);
      this.pass(next[1].due);
      next[1].fn();
      await flush();
    }
    this.pass(target);
    await flush();
  }
  private pass(mono: number): void {
    const step = Math.max(0, mono - this.mono);
    this.current += step;
    this.mono += step;
  }
  pending(): number {
    return this.timers.size;
  }
}

type Step = Reading | 'throw' | 'hang';

/** Driver whose reads and opens follow a script; records calls. */
export class ScriptedDriver implements RoasterDriver {
  readonly kind = 'scripted';
  calls: Array<{ op: 'open' | 'close' | 'read' | 'event'; at: number; detail?: string }> = [];
  reads: Step[] = [];
  opens: Array<'ok' | 'throw'> = [];
  fallback: Step = { bt: 100, et: 130 };
  constructor(private readonly clock: Clock) {}
  async open(): Promise<void> {
    this.calls.push({ op: 'open', at: this.clock.now() });
    if ((this.opens.shift() ?? 'ok') === 'throw') throw new Error('open failed');
  }
  read(): Promise<Reading> {
    this.calls.push({ op: 'read', at: this.clock.now() });
    const step = this.reads.length ? this.reads.shift()! : this.fallback;
    if (step === 'hang') return new Promise(() => {});
    if (step === 'throw') return Promise.reject(new Error('read failed'));
    return Promise.resolve(step);
  }
  async close(): Promise<void> {
    this.calls.push({ op: 'close', at: this.clock.now() });
  }
  onSessionEvent(type: string, atMs: number): void {
    this.calls.push({ op: 'event', at: atMs, detail: type });
  }
}

export const TEST_PROFILE: MachineProfile = {
  id: 'test',
  name: 'Test',
  manufacturer: 'Test',
  driver: 'scripted',
  channels: [],
};

export const tempDir = (prefix = 'roastd-') => mkdtempSync(join(tmpdir(), prefix));

export function testSocketPath(): string {
  const id = Math.random().toString(36).slice(2);
  return process.platform === 'win32' ? `\\\\.\\pipe\\roastd-test-${id}` : join(tempDir('roastd-sock-'), 's.sock');
}
