import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Changeover } from '@roast/protocol/browser';
import { ChangeoverPanel, dayNumber } from '../src/components/ChangeoverPanel';

const panel = (seen: Changeover): string =>
  renderToStaticMarkup(<ChangeoverPanel locale="vi" seen={seen} batchId="PS-20261230-02" samples={[]} enabled send={async () => ({ ok: true, value: null })} onError={() => {}} />);

test('beans out: the time, and nothing to press but "not yet"', () => {
  const html = panel({ kind: 'out', t: 1388, bt: 229 });
  expect(html).toContain('23:08');
  expect(html).toContain('229,0°');
  expect(html.match(/<button/g)).toHaveLength(1);
  expect(html).toContain('Chưa ra');
});

test('the next batch started: both batches by their number, and the seconds between them', () => {
  const html = panel({ kind: 'swapped', prevId: 'PS-20261230-01', dropT: 1388, dropBt: 229, chargeT: 1414, chargeBt: 219, rejoin: true, limits: { lo: 1358, hi: 1500 } });
  for (const s of ['Mẻ 1 xả lúc', '23:08', 'Mẻ 2 nạp sau đó', '26 giây', 'Sửa', 'Đúng']) expect(html).toContain(s);
});

test('the number of the day', () => {
  expect(dayNumber('PS-20261230-02')).toBe('2');
  expect(dayNumber('PS-20261230-12')).toBe('12');
});
