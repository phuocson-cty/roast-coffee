import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { initialView } from '@roast/client';
import type { BatchListItem } from '@roast/protocol/browser';
import { batchesOf, dayStart } from '../src/review/dayReview';
import { DayReviewScreen } from '../src/screens/DayReviewScreen';
import { THEMES } from '../src/theme/tokens';

const item = (n: number, status: BatchListItem['status'], fc: number | null): BatchListItem =>
  ({ id: `PS-20261230-0${n}`, lot: 'xô cũ', weightKg: 30, roastedKg: null, operator: '', profileId: '', chargeAt: n * 1000, endedAt: null, status, summary: { totalSec: 1388, dropBt: 229, dtr: null, weightLossPct: null, fc: fc === null ? null : { t: 1357, bt: fc } } }) as unknown as BatchListItem;

test('the batches of the day in the order they were roasted, without the one in the drum', () => {
  const items = [item(4, 'roasting', null), item(3, 'aborted', null), item(2, 'dropped', null), item(1, 'dropped', 225)];
  expect(batchesOf(items, 2000).map((b) => b.id.slice(-1))).toEqual(['2', '3']);
});

test('a day that began before midnight is one day', () => {
  const now = new Date(2026, 11, 31, 1, 0).getTime();
  const began = new Date(2026, 11, 30, 21, 0).getTime();
  expect(dayStart(began, now)).toBe(began);
  expect(dayStart(null, now)).toBe(new Date(2026, 11, 31).getTime());
});

test('what is missing is said at the top, and a bad batch has nothing to fill in', () => {
  const nothing = async () => ({ ok: true as const, value: null });
  const batches = [item(1, 'dropped', 225), item(2, 'dropped', null), item(3, 'aborted', null)];
  const html = renderToStaticMarkup(<DayReviewScreen view={{ ...initialView, locale: 'vi' }} batches={batches} tokens={THEMES.light} send={nothing} notify={() => {}} onChanged={() => {}} backLabel="x" onBack={() => {}} onDone={() => {}} />);
  for (const s of ['FC mẻ 2 · kg ra của 2 mẻ', '22:37 · 225,0°', 'Không rõ', 'mẻ đầu, so riêng', 'Mẻ hỏng', '1 mẻ hỏng']) expect(html).toContain(s);
  expect(html).toContain('Kg ra mẻ 2');
  expect(html).not.toContain('Kg ra mẻ 3');
  expect(html).not.toContain('Lưu và gửi'); // e-mail is not set up here
});
