import { describe, expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { pillsFor, initialFlow } from '@roast/client';
import type { BatchMeta, RoastEvent, Sample } from '@roast/core';
import type { BatchData } from '@roast/protocol/browser';
import { ActionBar } from '../src/components/ActionBar';
import { MarkNotice, MarkPanel } from '../src/components/MarkDock';
import { MarkList } from '../src/components/MarkList';
import { changeLines, markPoint, previewEvents, recentMark, sendMark, stepTo } from '../src/review/markEdit';

const bt = (t: number): number => (t <= 90 ? 200 - (110 * t) / 90 : 90 + (t - 90) / 2);
const samples: Sample[] = Array.from({ length: 301 }, (_, t) => ({ t, bt: bt(t), et: 220, ror: null }));
const ev = (type: RoastEvent['type'], t: number, source = 'Lan'): RoastEvent => ({ type, t, bt: bt(t), et: 220, source });
const running = [ev('CHARGE', 0), ev('TP', 90, 'auto'), ev('FC', 150)];
const finished = [...running, ev('DROP', 300)];
const send = async () => ({ ok: true as const, value: null });

describe('recentMark', () => {
  test('the mark an operator just made, for 15 s, and never one roastd made', () => {
    expect(recentMark(running, 160)?.type).toBe('FC');
    expect(recentMark(running, 165)?.type).toBe('FC');
    expect(recentMark(running, 166)).toBeNull();
    expect(recentMark([ev('CHARGE', 0), ev('TP', 90, 'auto')], 95)).toBeNull();
    expect(recentMark([ev('CHARGE', 0)], 3)).toBeNull();
  });
});

describe('previewEvents and stepTo', () => {
  test('the preview shows the Dry End that a save would fill in, and leaves the marks alone when a time is refused', () => {
    const c = { events: finished, samples, endT: 300 };
    expect(previewEvents(c, 'FC', 240, 150, false).find((e) => e.type === 'DRY_END')).toMatchObject({ t: 210, bt: 150 });
    expect(previewEvents(c, 'FC', 240, null, false).some((e) => e.type === 'DRY_END')).toBe(false);
    expect(previewEvents(c, 'FC', 400, 150, false)).toBe(finished);
  });

  test('a step stops at the limits, and stays where there is no room', () => {
    expect(stepTo(100, 10, { lo: 91, hi: 105 })).toBe(105);
    expect(stepTo(95, -10, { lo: 91, hi: 105 })).toBe(91);
    expect(stepTo(95, 1, { lo: 96, hi: 94 })).toBe(95);
  });
});

test('sendMark gives a refusal in the words of the screen, and a throw as text', async () => {
  const refused = async () => ({ ok: false as const, code: 'BAD_REQUEST' as const, message: 'no', reason: 'mark_out_of_range' as const });
  expect(await sendMark(refused, 'vi', 'A', 'FC', 3)).toEqual({ ok: false, error: 'Mốc này phải nằm giữa hai mốc bên cạnh. Hãy chọn thời điểm khác.' });
  const thrown = async () => Promise.reject(new Error('gone'));
  expect(await sendMark(thrown, 'vi', 'A', 'FC', 3)).toEqual({ ok: false, error: 'gone' });
});

test('what changed is written as old and new, with the comma of the language', () => {
  expect(changeLines('vi', [{ type: 'DRY_END', from: null, to: ev('DRY_END', 210) }, { type: 'FC', from: ev('FC', 151), to: null }])).toEqual(['Khô: chưa có → 03:30 · 150,0°', 'FC: 02:31 · 120,5° → bỏ']);
  expect(markPoint('en', { t: 61.4, bt: null })).toBe('01:01 · —');
});

describe('the screens', () => {
  const bar = (onEdit?: () => void): string => {
    const { pills, defaultIndex } = pillsFor({ state: 'DEVELOPMENT', events: running });
    return renderToStaticMarkup(<ActionBar locale="vi" pills={pills} defaultIndex={defaultIndex} flow={initialFlow()} disabled={false} onRun={() => {}} onEdit={onEdit} editing="FC" />);
  };
  test('a made mark can be opened while the batch roasts; Charge cannot, and nothing can without onEdit', () => {
    expect(bar(() => {})).toContain('aria-label="Sửa mốc FC, 02:30"');
    expect(bar(() => {})).toMatch(/data-slot="start" aria-disabled="true"/);
    expect(bar()).not.toContain('Sửa mốc');
  });

  test('the notice names the mark and offers Undo; after a correction it only says what was done', () => {
    const notice = (said: string | null) => renderToStaticMarkup(<MarkNotice locale="vi" batchId="A" mark={{ ...ev('FC', 151), type: 'FC' }} said={said} enabled send={send} onSaid={() => {}} onError={() => {}} />);
    expect(notice(null)).toContain('Đã ghi FC lúc 02:31 · 120,5°');
    expect(notice(null)).toContain('Hoàn tác');
    expect(notice('Đã bỏ mốc FC')).not.toContain('Hoàn tác');
  });

  test('a mark roastd made can be moved, not taken away', () => {
    const panel = (source: string) => renderToStaticMarkup(<MarkPanel locale="vi" batchId="A" mark={{ ...ev('TP', 90, source), type: 'TP' }} at={90} bt={90} limits={{ lo: 1, hi: 149 }} enabled send={send} onAt={() => {}} onClose={() => {}} onSaid={() => {}} />);
    expect(panel('auto')).not.toContain('Bỏ mốc');
    expect(panel('Lan')).toContain('Bỏ mốc');
    expect(panel('Lan')).toContain('Từ 00:01 đến 02:29');
  });

  test('the list of a finished batch: missing marks can be added, the filled-in one is announced, the figures compared', () => {
    const data: BatchData = { meta: { id: 'A' } as BatchMeta, samples, events: finished, summary: null };
    const list = (at: number | null) =>
      renderToStaticMarkup(
        <MarkList locale="vi" data={data} shown={at === null ? finished : previewEvents({ events: finished, samples, endT: 300 }, 'FC', at, 150, false)} editing={at === null ? null : { type: 'FC', at }} onEditing={() => {}} dryEndC={150} send={send} onSaved={() => {}} />,
      );
    expect(list(null)).toContain('aria-label="Thêm mốc Khô"');
    expect(list(null)).toContain('aria-label="Sửa mốc FC"');
    expect(list(240)).toContain('tự điền khi lưu');
    expect(list(240)).toContain('20,0%');
    expect(list(240)).toContain('đang lưu: 50,0%');
  });
});
