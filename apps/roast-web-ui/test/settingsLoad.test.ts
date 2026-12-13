import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@roast/core';
import type { Command } from '@roast/protocol/browser';
import { loadSettings } from '../src/settings/load';
import { configured } from './settingsFixtures';

const machines = { profiles: [{ id: 'simulator', name: 'Simulator', manufacturer: 'none' }], ports: [] };

describe('loadSettings', () => {
  test('reads the settings first and the machines only after the first answer', async () => {
    const order: string[] = [];
    const send = vi.fn(async (c: Command): Promise<Result<unknown>> => {
      order.push(`start ${c.cmd}`);
      await Promise.resolve();
      order.push(`end ${c.cmd}`);
      return c.cmd === 'get_settings' ? { ok: true, value: configured() } : { ok: true, value: machines };
    });
    const r = await loadSettings(send);
    expect(order).toEqual(['start get_settings', 'end get_settings', 'start list_machines', 'end list_machines']);
    expect(r).toEqual({ ok: true, settings: configured(), machines, machinesError: null });
  });
  test('a failed settings read stops there and asks for no machines', async () => {
    const fail: Result<unknown> = { ok: false, code: 'BAD_REQUEST', message: 'No PIN' };
    const send = vi.fn(async (_c: Command) => fail);
    const r = await loadSettings(send);
    expect(r).toEqual({ ok: false, result: fail });
    expect(send).toHaveBeenCalledTimes(1);
  });
  test('a failed machines read keeps the settings and reports the failure', async () => {
    const fail: Result<unknown> = { ok: false, code: 'INTERNAL', message: 'boom' };
    const send = async (c: Command): Promise<Result<unknown>> => (c.cmd === 'get_settings' ? { ok: true, value: configured() } : fail);
    const r = await loadSettings(send);
    expect(r).toEqual({ ok: true, settings: configured(), machines: null, machinesError: fail });
  });
  test('a send that throws is a failed result, never a rejection', async () => {
    const send = async (_c: Command): Promise<Result<unknown>> => {
      throw new Error('socket gone');
    };
    expect(await loadSettings(send)).toEqual({ ok: false, result: { ok: false, code: 'INTERNAL', message: 'socket gone' } });
  });
});
