import { describe, expect, test } from 'vitest';
import type { Result } from '@roast/core';
import { NOTE_MAX, type Command } from '@roast/protocol/browser';
import { noteCommand, quickSend } from '../src/app/quickLog';

describe('noteCommand', () => {
  test('a note is trimmed and sent as it is', () => {
    expect(noteCommand('  fs1q xanh đều ')).toEqual({ cmd: 'note', text: 'fs1q xanh đều' });
  });

  test('an empty or blank note sends nothing', () => {
    expect(noteCommand('')).toBeNull();
    expect(noteCommand('   ')).toBeNull();
  });

  test('a long note is clipped to NOTE_MAX', () => {
    const cmd = noteCommand('n'.repeat(NOTE_MAX + 20));
    expect(cmd).toEqual({ cmd: 'note', text: 'n'.repeat(NOTE_MAX) });
  });

  test('a clip never leaves half of a surrogate pair', () => {
    const cmd = noteCommand(`${'n'.repeat(NOTE_MAX - 1)}😀`);
    expect(cmd).toEqual({ cmd: 'note', text: 'n'.repeat(NOTE_MAX - 1) });
  });
});

describe('quickSend', () => {
  const cmd: Command = { cmd: 'note', text: 'x' };
  const setup = (offline: boolean, reply: () => Promise<Result<unknown>>) => {
    const sent: Command[] = [];
    const told: Array<[string, string]> = [];
    const deps = {
      send: async (c: Command) => {
        sent.push(c);
        return reply();
      },
      notify: (text: string, kind: 'info' | 'error') => told.push([text, kind]),
      offline,
      locale: 'en' as const,
    };
    return { deps, sent, told };
  };

  test('sends the command and says nothing when it works', async () => {
    const { deps, sent, told } = setup(false, async () => ({ ok: true, value: null }));
    expect(await quickSend(deps, cmd)).toBe(true);
    expect(sent).toEqual([cmd]);
    expect(told).toEqual([]);
  });

  test('a refusal is shown as an error', async () => {
    const { deps, told } = setup(false, async () => ({ ok: false, code: 'BAD_REQUEST', message: 'no batch is running' }));
    expect(await quickSend(deps, cmd)).toBe(false);
    expect(told).toEqual([['no batch is running', 'error']]);
  });

  test('a send that throws is an error too, never an exception', async () => {
    const { deps, told } = setup(false, async () => {
      throw new Error('socket closed');
    });
    expect(await quickSend(deps, cmd)).toBe(false);
    expect(told).toEqual([['socket closed', 'error']]);
  });

  test('offline sends nothing and says not connected', async () => {
    const { deps, sent, told } = setup(true, async () => ({ ok: true, value: null }));
    expect(await quickSend(deps, cmd)).toBe(false);
    expect(sent).toEqual([]);
    expect(told).toHaveLength(1);
    expect(told[0]![1]).toBe('error');
  });
});
