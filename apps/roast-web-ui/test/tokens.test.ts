import { describe, expect, test, vi } from 'vitest';
import { THEMES, applyTheme, loadTheme } from '../src/theme/tokens';

describe('loadTheme', () => {
  test('defaults to light', () => {
    expect(loadTheme({ getItem: () => null })).toBe('light');
  });
  test('keeps a known theme', () => {
    expect(loadTheme({ getItem: () => 'dark' })).toBe('dark');
  });
  test('falls back to light for an unknown value', () => {
    expect(loadTheme({ getItem: () => 'neon' })).toBe('light');
  });
});

describe('THEMES', () => {
  const keys = ['bg', 'panel', 'line', 'text', 'dim', 'bt', 'et', 'ror', 'accent', 'ref', 'dry', 'mai', 'dev'];
  for (const name of ['light', 'dark', 'warm'] as const) {
    test(`${name} has all 13 tokens as hex colours`, () => {
      const theme = THEMES[name] as unknown as Record<string, unknown>;
      expect(Object.keys(theme).sort()).toEqual([...keys].sort());
      for (const k of keys) {
        expect(typeof theme[k]).toBe('string');
        expect(String(theme[k]).startsWith('#')).toBe(true);
        expect(String(theme[k]).length).toBeGreaterThan(1);
      }
    });
  }
});

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe('muted text', () => {
  for (const name of ['light', 'dark', 'warm'] as const) {
    test(`is at least 4.5:1 on the page and on a card in ${name}`, () => {
      const theme = THEMES[name];
      expect(contrast(theme.dim, theme.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.dim, theme.panel)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe('applyTheme', () => {
  test('sets CSS variables from the tokens', () => {
    const setProperty = vi.fn();
    applyTheme({ style: { setProperty } } as unknown as HTMLElement, 'light');
    expect(setProperty).toHaveBeenCalledWith('--bt', THEMES.light.bt);
    expect(setProperty).toHaveBeenCalledWith('--bt', '#0f8f78');
    expect(setProperty).toHaveBeenCalledWith('--acc', THEMES.light.accent);
  });
});
