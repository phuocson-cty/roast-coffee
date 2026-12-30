import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { initialFlow, initialView, type FlowState, type ViewModel } from '@roast/client';
import { TopBar, type TopBarProps } from '../src/components/TopBar';
import { THEME_NAMES } from '../src/theme/tokens';

const bar = (over: Partial<ViewModel> = {}, props: Partial<TopBarProps> = {}): string =>
  renderToStaticMarkup(
    createElement(TopBar, {
      view: { ...initialView, locale: 'vi', connected: true, clockSynced: true, email: { ready: true, defaultTo: null, queued: 0 }, ...over },
      bridgeError: null,
      tab: 'roast',
      onTab: () => {},
      theme: THEME_NAMES[0]!,
      onTheme: () => {},
      onLocale: () => {},
      voice: 'off',
      onVoice: () => {},
      flow: initialFlow(),
      onRun: () => {},
      ...props,
    }),
  );

const batch = { id: 'PS-20261213-05', lot: 'Cầu Đất', weightKg: 15, operator: 'Lan' } as unknown as ViewModel['batch'];
const roasting: Partial<ViewModel> = { state: 'ROASTING', batch };
const secondary = (html: string): string[] => [...html.matchAll(/data-secondary="(\w+)"/g)].map((m) => m[1]!);

describe('TopBar status', () => {
  test('it says how many e-mails are waiting, and nothing when none are or the page has lost the Pi', () => {
    const queued = { email: { ready: true, defaultTo: null, queued: 2 } };
    expect(bar(queued)).toContain('Email chờ gửi: 2');
    expect(bar({ ...queued, locale: 'en' })).toContain('Emails waiting: 2');
    expect(bar()).not.toContain('Email chờ gửi');
    expect(bar({ ...queued, connected: false })).not.toContain('Email chờ gửi');
  });

  test('when all is well it shows the dot alone: the link and device words are for trouble', () => {
    const ok = bar({ device: { status: 'ok' } as ViewModel['device'] });
    expect(ok).toContain('dot ok');
    expect(ok).toContain('class="sr-only">Đã kết nối<');
    expect(ok).not.toContain('Máy rang: tốt');
    expect(bar({ device: { status: 'no_signal' } as ViewModel['device'] })).toContain('Máy rang không có tín hiệu');
    expect(bar({ connected: false })).toContain('class="link-text">Không kết nối được roastd<');
  });

  test('while roasting: the recording mark, the sample count and one line for the batch', () => {
    const html = bar(roasting);
    expect(html).toContain('● Đang ghi');
    expect(html).toContain('class="top-item num samples"');
    expect(html).toContain('>#05 · Cầu Đất · 15,0 kg · Lan<');
    expect(html).not.toContain('Sẵn sàng');
  });

  test('with no batch running it says it is ready for the next one, after Drop too', () => {
    for (const state of ['IDLE', 'SUMMARY'] as const) {
      const html = bar({ state, batch: state === 'SUMMARY' ? batch : null });
      expect(html, state).toContain('>Sẵn sàng · mẻ tiếp theo<');
      expect(html, state).not.toContain('Đang ghi');
    }
    expect(bar({ connected: false })).not.toContain('Sẵn sàng');
  });
});

describe('TopBar buttons', () => {
  const email = { email: { ready: true, defaultTo: null, queued: 0 } };

  test('the buttons that are not marks are here: reference and past when idle, e-mail too after Drop', () => {
    expect(secondary(bar({ state: 'IDLE' }))).toEqual(['overlay_load', 'past']);
    expect(secondary(bar({ state: 'SUMMARY', ...email }))).toEqual(['email', 'overlay_set', 'past']);
    expect(bar({ state: 'SUMMARY', ...email })).toContain('>Gửi email<');
  });

  test('while a batch runs there is Abort alone, labelled Mẻ này hỏng, outside the menu', () => {
    const html = bar(roasting);
    expect(secondary(html)).toEqual(['abort']);
    expect(html).toMatch(/class="btn stop top-abort"[^>]*aria-pressed="false"[^>]*><span>Mẻ này hỏng<\/span><\/button>/);
    expect(html.indexOf('data-secondary="abort"')).toBeLessThan(html.indexOf('class="top-menu'));
  });

  test('Abort armed by its first press says to press again', () => {
    const armed: FlowState = { ...initialFlow(), mode: 'confirm', armed: { pill: 'abort', at: 0, batchId: 'PS-20261213-05' } };
    const html = bar(roasting, { flow: armed });
    expect(html).toMatch(/class="btn stop top-abort armed"[^>]*aria-pressed="true"/);
    expect(html).toContain('Chạm lần nữa để xác nhận');
  });

  test('on another tab, or with the Details screen open, the roast buttons are not here; the tabs and theme always are', () => {
    for (const props of [{ tab: 'batches' }, { tab: 'settings' }, { detailsOpen: true }] as const) {
      const html = bar(roasting, props);
      expect(secondary(html)).toEqual([]);
      expect(html.match(/class="tab-btn/g)).toHaveLength(3);
      expect(html).toContain('<select');
    }
  });

  test('the menu button for a phone is closed at first and owns no Esc', () => {
    const html = bar();
    expect(html).toMatch(/class="btn menu-btn" aria-label="Menu" aria-expanded="false"/);
    expect(html).not.toContain('data-owns-escape');
  });
});

test('the menu offers every language by its own name, with the one in use chosen', () => {
  const html = bar({ locale: 'en' });
  expect(html).toContain('>Tiếng Việt<');
  expect(html).toContain('<option value="en" selected="">English</option>');
});

describe('TopBar sound button', () => {
  test('it says what a press does, in each state', () => {
    expect(bar()).toMatch(/class="btn voice-btn is-off" aria-label="Bật giọng đọc"[^>]*aria-pressed="false"/);
    expect(bar({}, { voice: 'on' })).toMatch(/class="btn voice-btn is-on" aria-label="Tắt giọng đọc"[^>]*aria-pressed="true"/);
    expect(bar({}, { voice: 'waiting' })).toMatch(/class="btn voice-btn is-waiting" aria-label="Chạm để bật lại tiếng"[^>]*aria-pressed="true"/);
  });
});
