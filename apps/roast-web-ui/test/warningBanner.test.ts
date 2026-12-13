import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { LongBatchBanner, WarningBanner } from '../src/components/WarningBanner';

describe('WarningBanner', () => {
  test('is an alert with the title and every warning', () => {
    const html = renderToStaticMarkup(createElement(WarningBanner, { locale: 'vi', warnings: ['unknown key machine.prot', 'unknown key lot'] }));
    expect(html).toBe(
      '<div class="banner config" role="alert"><strong>Cảnh báo cấu hình</strong><span>unknown key machine.prot</span><span>unknown key lot</span></div>',
    );
    expect(renderToStaticMarkup(createElement(WarningBanner, { locale: 'en', warnings: ['x'] }))).toContain('<strong>Configuration warning</strong>');
  });

  test('is nothing without warnings', () => {
    expect(renderToStaticMarkup(createElement(WarningBanner, { locale: 'vi', warnings: [] }))).toBe('');
  });
});

describe('LongBatchBanner', () => {
  test('warns with the minutes run, in the screen language', () => {
    const html = renderToStaticMarkup(createElement(LongBatchBanner, { locale: 'vi', minutes: 31 }));
    expect(html).toBe('<div class="banner" role="status"><strong>Mẻ đã chạy 31 phút: quên Xả?</strong></div>');
  });

  test('is nothing while the batch is not long', () => {
    expect(renderToStaticMarkup(createElement(LongBatchBanner, { locale: 'vi', minutes: null }))).toBe('');
  });
});
