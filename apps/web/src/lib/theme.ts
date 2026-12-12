import { useCallback, useSyncExternalStore } from 'react';

export type ThemeId = 'catppuccin' | 'rosepine' | 'tokyo' | 'gruvbox' | 'nord' | 'latte';

/** dots: --bg, --ac, --ok of the theme (a test keeps dots[0] equal to themes.css). */
export const THEMES: ReadonlyArray<{ id: ThemeId; name: string; dots: [string, string, string] }> =
  [
    { id: 'catppuccin', name: 'catppuccin', dots: ['#1e1e2e', '#cba6f7', '#a6e3a1'] },
    { id: 'rosepine', name: 'rosé pine', dots: ['#191724', '#ebbcba', '#9ccfd8'] },
    { id: 'tokyo', name: 'tokyo night', dots: ['#1a1b26', '#7aa2f7', '#9ece6a'] },
    { id: 'gruvbox', name: 'gruvbox', dots: ['#282828', '#fabd2f', '#b8bb26'] },
    { id: 'nord', name: 'nord', dots: ['#2e3440', '#88c0d0', '#a3be8c'] },
    { id: 'latte', name: 'catppuccin latte', dots: ['#eff1f5', '#8839ef', '#40a02b'] },
  ];

export const DEFAULT_THEME: ThemeId = 'catppuccin';

const STORAGE_KEY = 'strlts.theme';
const EVENT = 'strlts:theme';

function isThemeId(v: unknown): v is ThemeId {
  return THEMES.some((t) => t.id === v);
}

export function readStoredTheme(): ThemeId {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isThemeId(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function setMeta(name: string, content: string): void {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = name;
    document.head.append(meta);
  }
  meta.content = content;
}

export function applyTheme(id: ThemeId, opts: { persist?: boolean } = {}): void {
  document.documentElement.dataset.theme = id;
  // The browser chrome and native controls follow the theme too. dots[0] is the theme's --bg.
  setMeta('theme-color', THEMES.find((t) => t.id === id)!.dots[0]);
  setMeta('color-scheme', id === 'latte' ? 'light' : 'dark');
  if (opts.persist) {
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* storage unavailable: the theme still applies for this session */
    }
  }
  window.dispatchEvent(new Event(EVENT));
}

function currentTheme(): ThemeId {
  const v = document.documentElement.dataset.theme;
  return isThemeId(v) ? v : DEFAULT_THEME;
}

function subscribe(notify: () => void): () => void {
  window.addEventListener(EVENT, notify);
  return () => window.removeEventListener(EVENT, notify);
}

export function useTheme(): [ThemeId, (id: ThemeId) => void] {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => DEFAULT_THEME);
  const set = useCallback((id: ThemeId) => applyTheme(id, { persist: true }), []);
  return [theme, set];
}
