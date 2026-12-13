import { userInfo } from 'node:os';
import { expect, test } from 'vitest';
import type { BatchData, RoasteryInfo } from '@roast/protocol';
import { summarize, type RoastEvent } from '@roast/core';
import { mailChartSvg } from '../src/mail/chart.js';
import { composeReport, composeTest, redact } from '../src/mail/compose.js';

const TZ = 'Asia/Ho_Chi_Minh';
const roastery: RoasteryInfo = { name: 'Phước Sơn', prefix: 'PS', address: '12 Đường Cầu Đất, Đà Lạt', contact: '0909 000 000' };

const ev = (type: RoastEvent['type'], t: number, bt: number | null, payload?: RoastEvent['payload']): RoastEvent => ({
  type, t, bt, et: null, source: 'auto', ...(payload ? { payload } : {}),
});

function batch(o: { lot?: string; roastedKg?: number | null; chargeBt?: number; events?: RoastEvent[] } = {}): BatchData {
  const meta: BatchData['meta'] = {
    id: 'PS-20261208-01', lot: o.lot ?? 'Cau Dat', weightKg: 15, roastedKg: o.roastedKg ?? null, operator: 'Lan',
    profileId: 'simulator', chargeAt: Date.UTC(2026, 11, 8, 7, 5), endedAt: null, status: 'dropped',
  };
  const events = o.events ?? [
    ev('CHARGE', 0, o.chargeBt ?? 200.1),
    ev('TP', 90, 95.04),
    ev('DRY_END', 300, 150),
    ev('FC', 540, 196.25),
    ev('DROP', 660, 205.5),
    ev('GAS_AIR', 120, 110, { gas: 60, air: 30 }),
    ev('NOTE', 400, 180, { text: 'a & b <i>' }),
  ];
  return { meta, samples: [], events, summary: summarize(meta, events) };
}

function compose(o: {
  b?: BatchData; roastery?: RoasteryInfo | undefined; locale?: 'vi' | 'en';
  logo?: { content: Buffer; contentType: string } | null; chart?: Buffer | null; internal?: boolean; previous?: BatchData | null;
} = {}) {
  const b = o.b ?? batch();
  return composeReport({
    b, summary: b.summary!, roastery: 'roastery' in o ? o.roastery : roastery, locale: o.locale ?? 'vi', timeZone: TZ,
    from: 'roaster@example.com', to: 'buyer@example.com', png: Buffer.from('PNGDATA'), csv: 'a;b\n', logo: o.logo ?? null,
    chart: o.chart ?? null, internal: o.internal ?? false, previous: o.previous?.summary ?? null,
  });
}

test('subject carries the roastery and batch id', () => {
  expect(compose().subject).toBe('Phước Sơn · Báo cáo mẻ rang PS-20261208-01');
  expect(compose({ locale: 'en' }).subject).toBe('Phước Sơn · Roast report PS-20261208-01');
  expect(compose({ roastery: undefined }).subject).toBe('Báo cáo mẻ rang PS-20261208-01');
  expect(compose({ roastery: undefined, locale: 'en' }).subject).toBe('Roast report PS-20261208-01');
  const m = compose();
  expect(m.from).toBe('"Phước Sơn" <roaster@example.com>');
  expect(m.to).toBe('buyer@example.com');
  expect(compose({ roastery: undefined }).from).toBe('roaster@example.com');
});

test('the from name cannot break out of its quotes or add a header', () => {
  const m = compose({ roastery: { name: 'A"B\r\nBcc: x@y.z', prefix: 'PS' } });
  expect(m.from).toBe('"A\\"B Bcc: x@y.z" <roaster@example.com>');
  expect(m.subject).not.toMatch(/[\r\n]/);
});

test('a from address with a line break stays on one line', () => {
  const b = batch();
  const m = composeReport({
    b, summary: b.summary!, roastery, locale: 'vi', timeZone: TZ, from: 'roaster@example.com\r\nBcc: x@y.z',
    to: 'buyer@example.com', png: Buffer.from('P'), csv: '', logo: null, chart: null, internal: false, previous: null,
  });
  expect(m.from).not.toMatch(/[\r\n]/);
  expect(m.from).toBe('"Phước Sơn" <roaster@example.com Bcc: x@y.z>');
  const bare = composeTest({ roastery: undefined, locale: 'en', from: 'a@b.co\nBcc: x@y.z', to: 'buyer@example.com' });
  expect(bare.from).not.toMatch(/[\r\n]/);
});

test('user text is escaped in the html', () => {
  const b = batch({ lot: '<script>x</script>' });
  const m = compose({ b, roastery: { name: 'Rang <b>&</b>', prefix: 'PS', address: '"1" <a>', contact: "x'y" } });
  expect(m.html).toContain('&lt;script&gt;x&lt;/script&gt;');
  expect(m.html).not.toContain('<script>');
  expect(m.html).toContain('a &amp; b &lt;i&gt;');
  expect(m.html).not.toContain('a & b <i>');
  expect(compose({ b: batch({ lot: 'L' }), internal: true }).html).toContain('Lan');
  expect(m.html).toContain('Rang &lt;b&gt;&amp;&lt;/b&gt;');
  expect(m.html).toContain('&quot;1&quot; &lt;a&gt;');
  expect(m.html).toContain('x&#39;y');
  expect(m.text).toContain('<script>x</script>');
  expect(m.text).toContain('a & b <i>');
  expect(m.text).not.toContain('&lt;');
});

test('weight out and loss show a dash until the roasted weight is known', () => {
  const without = compose();
  expect(without.text).toContain('Cân vào: 15,0 kg');
  expect(without.text).toContain('Cân ra: —');
  expect(without.text).toContain('Hao hụt: —');

  const withRoasted = compose({ b: batch({ roastedKg: 12.6 }) });
  expect(withRoasted.text).toContain('Cân ra: 12,6 kg');
  expect(withRoasted.text).toContain('Hao hụt: 16,0%');
  expect(withRoasted.html).toContain('16,0%');
});

test('the report reads as sentences, filed under the part of the roast they happened in', () => {
  const text = compose().text;
  expect(text).toContain('Báo cáo mẻ rang PS-20261208-01');
  expect(text).toContain('Cau Dat · 08/12/2026 14:05');
  expect(text).toContain('Kính gửi anh/chị,');
  expect(text).toContain('Mẻ Cau Dat đã hoàn thành. Thời gian rang 11 phút, nhiệt độ xả 206 °C.');
  expect(text).toContain('Sấy (0:00 – 5:00)\nNạp hạt ở 200 °C. Điểm quay đầu lúc 1:30, 95 °C. Chỉnh gas 60 lúc 2:00. Chỉnh gió 30 lúc 2:00. Kết thúc sấy lúc 5:00, 150 °C.');
  expect(text).toContain('Maillard (5:00 – 9:00)\nGhi chú lúc 6:40: “a & b <i>”.');
  expect(text).toContain('Phát triển (9:00 – 11:00)\nNổ lần 1 lúc 9:00, 196 °C. Xả lúc 11:00, 206 °C. Tỷ lệ phát triển 18,2%.');
  expect(text).toContain('Trân trọng,\nPhước Sơn\n12 Đường Cầu Đất, Đà Lạt\n0909 000 000');
});

test('the english report uses its own wording and number formats', () => {
  const text = compose({ locale: 'en', b: batch({ roastedKg: 12.6 }) }).text;
  expect(text).toContain('Batch Cau Dat is complete. Roast time 11 min, drop temperature 206 °C.');
  expect(text).toContain(': 16.0%');
  expect(text).toContain('Drying (0:00 – 5:00)\nCharged at 200 °C.');
  expect(text).toContain('Development ratio 18.2%.');
});

test('without dry end and first crack there is one part, and without first crack no development', () => {
  const bare = compose({ b: batch({ events: [ev('CHARGE', 0, 200), ev('DROP', 660, null)] }) }).text;
  expect(bare).toContain('Rang (0:00 – 11:00)\nNạp hạt ở 200 °C. Xả lúc 11:00, —.');
  expect(bare).toContain('Thời gian rang 11 phút.');
  expect(bare).not.toContain('Phát triển');
  expect(bare).not.toContain('Sấy (');

  const noFc = compose({ b: batch({ events: [ev('CHARGE', 0, 200), ev('DRY_END', 300, 150), ev('DROP', 660, 200)] }) }).text;
  expect(noFc).toContain('Sấy (0:00 – 5:00)');
  expect(noFc).toContain('Maillard (5:00 – 11:00)\nXả lúc 11:00, 200 °C.');
  expect(noFc).not.toContain('Phát triển');

  const skipped = batch({ events: [ev('CHARGE', 0, 200), ev('FC', 540, 196), ev('SC', 600, 210), ev('DROP', 660, 212)] });
  const noDry = compose({ b: skipped }).text;
  expect(noDry).toContain('Sấy (0:00 – 9:00)');
  expect(noDry).not.toContain('Trước nổ lần 1');
  expect(noDry).toContain('Nổ lần 2 lúc 10:00, 210 °C.');
  expect(compose({ b: skipped, locale: 'en' }).text).toContain('Drying (0:00 – 9:00)');
});

test('who roasted and the comparison are only for the manager', () => {
  const before = batch({ events: [ev('CHARGE', 0, 200), ev('FC', 520, 195), ev('DROP', 640, 203)] });
  const manager = compose({ internal: true, previous: before });
  expect(manager.text).toContain('Mẻ Cau Dat do Lan thực hiện đã hoàn thành.');
  expect(manager.text).toContain('Người rang: Lan');
  expect(manager.text).toContain('So với mẻ trước cùng lô: thời gian rang dài hơn 20 giây; nhiệt độ xả cao hơn 3 °C.');

  const customer = compose({ internal: false, previous: before });
  expect(customer.text).not.toContain('Lan');
  expect(customer.html).not.toContain('Lan');
  expect(customer.text).not.toContain('So với mẻ trước');

  expect(compose({ internal: true, previous: null }).text).not.toContain('So với mẻ trước');
  expect(compose({ internal: true, previous: batch() }).text).toContain('thời gian rang bằng nhau; nhiệt độ xả bằng nhau.');
});

test.each(['web', 'roast', 'roastd-ctl', userInfo().username])('an operator that is only a client default (%s) is not printed as a person', (login) => {
  const b = batch();
  b.meta.operator = login;
  const text = compose({ b, internal: true }).text;
  expect(text).toContain('Người rang: —');
  expect(text).toContain('Mẻ Cau Dat đã hoàn thành.');
});

test('the chart is inline when there is one', () => {
  const m = compose({ chart: Buffer.from('CHART') });
  expect(m.attachments[0]).toEqual({ filename: 'PS-20261208-01-chart.png', content: Buffer.from('CHART'), contentType: 'image/png', cid: 'chart' });
  expect(m.html).toContain('src="cid:chart"');
  expect(compose().html).not.toContain('cid:chart');
});

test('the mail chart names the marks in the reader language, and needs readings to draw', () => {
  const b = batch();
  expect(mailChartSvg(b, 'vi')).toBeNull();
  b.samples = [0, 90, 300, 540, 660].map((at, i) => ({ t: at, bt: [200, 95, 150, 196, 205][i]!, et: null, ror: null }));
  const vi = mailChartSvg(b, 'vi')!;
  for (const word of ['Quay đầu', 'Hết sấy', 'Nổ lần 1', 'Xả']) expect(vi).toContain(word);
  expect(mailChartSvg(b, 'en')).toContain('First crack');
});

test('the html has inline styles only and no external resources', () => {
  const m = compose({ logo: { content: Buffer.from('x'), contentType: 'image/png' } });
  expect(m.html).not.toMatch(/<style|<link|<script|https?:/i);
  expect(m.html).toContain('style="');
});

test('attachments are named after the batch', () => {
  const m = compose();
  expect(m.attachments).toEqual([
    { filename: 'PS-20261208-01.png', content: Buffer.from('PNGDATA'), contentType: 'image/png' },
    { filename: 'PS-20261208-01.csv', content: 'a;b\n', contentType: 'text/csv; charset=utf-8' },
  ]);
});

test('logo is inline only when valid', () => {
  const withLogo = compose({ logo: { content: Buffer.from('LOGO'), contentType: 'image/jpeg' } });
  const logo = withLogo.attachments.find((a) => a.cid === 'logo');
  expect(logo).toEqual({ filename: 'logo.jpg', content: Buffer.from('LOGO'), contentType: 'image/jpeg', cid: 'logo' });
  expect(withLogo.html).toContain('src="cid:logo"');
  expect(withLogo.attachments).toHaveLength(3);

  const png = compose({ logo: { content: Buffer.from('LOGO'), contentType: 'image/png' } });
  expect(png.attachments.find((a) => a.cid === 'logo')?.filename).toBe('logo.png');

  const without = compose();
  expect(without.attachments.some((a) => a.cid !== undefined)).toBe(false);
  expect(without.html).not.toContain('cid:logo');
});

test('the test email has one line of text and no attachments', () => {
  const vi = composeTest({ roastery, locale: 'vi', from: 'roaster@example.com', to: 'buyer@example.com' });
  expect(vi.subject).toBe('Phước Sơn · Thử gửi email từ roastd');
  expect(vi.from).toBe('"Phước Sơn" <roaster@example.com>');
  expect(vi.to).toBe('buyer@example.com');
  expect(vi.attachments).toEqual([]);
  // The text body carries the same roastery footer as the html: the body line, then name, address, contact.
  expect(vi.text.trim().split('\n').filter((l) => l !== '' && l !== '--')).toEqual([
    'Đây là email thử từ roastd. Nếu bạn đọc được thư này, việc gửi email đã hoạt động.',
    'Phước Sơn', '12 Đường Cầu Đất, Đà Lạt', '0909 000 000',
  ]);
  expect(vi.html).toContain('12 Đường Cầu Đất, Đà Lạt');
  expect(vi.html).toContain(vi.text.split('\n')[0]!);

  const en = composeTest({ roastery, locale: 'en', from: 'roaster@example.com', to: 'buyer@example.com' });
  expect(en.subject).toBe('Phước Sơn · Test email from roastd');
  const bare = composeTest({ roastery: undefined, locale: 'en', from: 'roaster@example.com', to: 'buyer@example.com' });
  expect(bare.subject).toBe('Test email from roastd');
  expect(bare.text.trim().split('\n')).toHaveLength(1);
  expect(bare.from).toBe('roaster@example.com');
});

test('redact hides the secret', () => {
  expect(redact('login failed for hunter2 with hunter2', 'hunter2')).toBe('login failed for *** with ***');
  expect(redact('bad a.b*c(d', 'a.b*c(d')).toBe('bad ***');
  expect(redact('nothing here', 'hunter2')).toBe('nothing here');
  expect(redact('keep me', undefined)).toBe('keep me');
  expect(redact('keep me', '')).toBe('keep me');
});
