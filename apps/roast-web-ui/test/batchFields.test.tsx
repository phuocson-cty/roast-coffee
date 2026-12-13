import { describe, expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Species } from '@roast/core';
import { BatchFields } from '../src/components/BatchFields';

const form = (over: { species?: Species | null; locale?: 'vi' | 'en'; cancel?: boolean; weightKg?: number } = {}): string =>
  renderToStaticMarkup(
    <BatchFields
      locale={over.locale ?? 'vi'}
      batchId="PS-1"
      species={over.species === undefined ? 'arabica' : over.species}
      lot="Cau Dat"
      weightKg={over.weightKg ?? 12.5}
      send={async () => ({ ok: true, value: null })}
      onSaved={() => {}}
      {...(over.cancel === false ? {} : { onCancel: () => {} })}
    />,
  );

describe('BatchFields', () => {
  test('shows the batch as it is: the species pressed, the detail, and the GREEN weight with a decimal comma', () => {
    const html = form();
    expect(html).toContain('Nguyên liệu');
    expect(html).toContain('value="Cau Dat"');
    expect(html).toContain('Khối lượng nhân xanh (kg)'); // never to be taken for the roasted weight
    expect(html).not.toContain('Khối lượng sau rang');
    expect(html).toContain('value="12,5"');
    expect(html).toContain('inputMode="decimal"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Arabica</);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3); // the other two and "none"
  });

  test('a batch with no species has "none" pressed; in English the labels and the point follow', () => {
    const html = form({ species: null, locale: 'en' });
    expect(html).toMatch(/aria-pressed="true"[^>]*>Not set</);
    expect(html).toContain('Green weight (kg)');
    expect(html).toContain('value="12.5"');
    expect(html).toContain('>Save<');
    expect(html).toContain('>Cancel<');
  });

  test('has no Cancel button when there is nothing to go back to', () => {
    expect(form({ cancel: false })).not.toContain('Hủy');
    expect(form()).toContain('Hủy');
    expect(form()).toContain('>Lưu<');
  });

  test('its fields do not share the roasted-weight box id', () => {
    expect(form()).not.toContain('id="weight-kg"');
  });
});
