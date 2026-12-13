export type ThemeName = 'light' | 'dark' | 'warm';

export interface ThemeTokens {
  bg: string;
  panel: string;
  line: string;
  text: string;
  dim: string;
  bt: string;
  et: string;
  ror: string;
  accent: string;
  ref: string;
  dry: string;
  mai: string;
  dev: string;
}

export const THEMES: Record<ThemeName, ThemeTokens> = {
  light: {
    bg: '#f6f2ea', panel: '#ffffff', line: '#e3dccf', text: '#231a14', dim: '#6f6358',
    bt: '#0f8f78', et: '#d6453d', ror: '#7a4fd0', accent: '#b8651b', ref: '#a39a8c',
    dry: '#f1e7b8', mai: '#efd3a6', dev: '#e8b3a6',
  },
  dark: {
    bg: '#0b0d10', panel: '#14181d', line: '#242b33', text: '#e8edf2', dim: '#7d8995',
    bt: '#38d9b4', et: '#ff6b6b', ror: '#b583ff', accent: '#f5b74a', ref: '#6b7683',
    dry: '#3d3a1f', mai: '#4a321d', dev: '#4a2320',
  },
  warm: {
    bg: '#1a0f0d', panel: '#2a1a16', line: '#4a2e27', text: '#f4e9dc', dim: '#a88f7e',
    bt: '#e9c46a', et: '#e76f51', ror: '#9fc5a0', accent: '#d9a35f', ref: '#8f7a6a',
    dry: '#4a4120', mai: '#5a3a1e', dev: '#5d2b24',
  },
};

export const THEME_NAMES: readonly ThemeName[] = ['light', 'dark', 'warm'];

export const THEME_STORAGE_KEY = 'roast.theme';

function isThemeName(v: unknown): v is ThemeName {
  return typeof v === 'string' && Object.hasOwn(THEMES, v);
}

/** The stored theme, or `light` when none is stored or the value is unknown. */
export function loadTheme(storage: Pick<Storage, 'getItem'>): ThemeName {
  const stored = storage.getItem(THEME_STORAGE_KEY);
  return isThemeName(stored) ? stored : 'light';
}

/** Sets the colour tokens of `name` as CSS variables (`--bg`, `--panel`, ...) on `root`. */
export function applyTheme(root: HTMLElement, name: ThemeName): void {
  const t = THEMES[name];
  root.style.setProperty('--bg', t.bg);
  root.style.setProperty('--panel', t.panel);
  root.style.setProperty('--line', t.line);
  root.style.setProperty('--text', t.text);
  root.style.setProperty('--dim', t.dim);
  root.style.setProperty('--bt', t.bt);
  root.style.setProperty('--et', t.et);
  root.style.setProperty('--ror', t.ror);
  root.style.setProperty('--acc', t.accent);
  root.style.setProperty('--ref', t.ref);
  root.style.setProperty('--dry', t.dry);
  root.style.setProperty('--mai', t.mai);
  root.style.setProperty('--dev', t.dev);
}
