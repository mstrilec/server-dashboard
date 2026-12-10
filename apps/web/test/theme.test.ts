import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THEMES, applyTheme, readStoredTheme } from '../src/lib/theme';

const css = readFileSync(resolve(__dirname, '../src/styles/themes.css'), 'utf8');
const VARS = [
  'bg',
  'bg2',
  's0',
  's1',
  'line',
  'tx',
  'sub',
  'mut',
  'ac',
  'ac2',
  'ok',
  'warn',
  'bad',
  'info',
  'c2',
];

function block(id: string): string | null {
  const re = new RegExp(`\\[data-theme=["']${id}["']\\]\\s*\\{([^}]*)\\}`);
  return re.exec(css)?.[1] ?? null;
}

function vars(id: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of (block(id) ?? '').matchAll(/--([a-z0-9]+)\s*:\s*(#[0-9a-fA-F]{6})/g))
    out[m[1]!] = m[2]!;
  return out;
}

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c: number[]): number => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: number[], b: number[]): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const mix = (a: string, t: number, b: string): number[] =>
  rgb(a).map((v, i) => v * t + rgb(b)[i]! * (1 - t));

describe('themes.css', () => {
  it('has a block with all 15 variables for every theme, and no extras', () => {
    for (const { id } of THEMES) {
      const v = vars(id);
      expect(Object.keys(v).sort(), id).toEqual([...VARS].sort());
    }
    const ids = [...css.matchAll(/\[data-theme=["']([a-z]+)["']\]/g)].map((m) => m[1]);
    expect(new Set(ids)).toEqual(new Set(THEMES.map((t) => t.id)));
  });

  it('lists themes in the agreed order', () => {
    expect(THEMES.map((t) => t.id)).toEqual([
      'catppuccin',
      'rosepine',
      'tokyo',
      'gruvbox',
      'nord',
      'latte',
    ]);
    expect(THEMES.map((t) => t.name)).toEqual([
      'catppuccin',
      'rosé pine',
      'tokyo night',
      'gruvbox',
      'nord',
      'catppuccin latte',
    ]);
  });

  it.each(THEMES.map((t) => t.id))('%s: text contrast on the window background', (id) => {
    const v = vars(id);
    const win = mix(v.bg!, 0.72, v.s1!);
    expect(ratio(rgb(v.tx!), win)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(rgb(v.sub!), win)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(rgb(v.mut!), win)).toBeGreaterThanOrEqual(3.0);
  });
});

describe('theme storage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it('falls back to catppuccin when localStorage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
    });
    expect(readStoredTheme()).toBe('catppuccin');
  });

  it('falls back on unknown ids and returns known ones', () => {
    localStorage.setItem('strlts.theme', 'nope');
    expect(readStoredTheme()).toBe('catppuccin');
    localStorage.setItem('strlts.theme', 'nord');
    expect(readStoredTheme()).toBe('nord');
  });

  it('applyTheme sets the attribute, persists and dispatches an event', () => {
    const onTheme = vi.fn();
    window.addEventListener('strlts:theme', onTheme);
    applyTheme('gruvbox', { persist: true });
    window.removeEventListener('strlts:theme', onTheme);
    expect(document.documentElement.dataset.theme).toBe('gruvbox');
    expect(localStorage.getItem('strlts.theme')).toBe('gruvbox');
    expect(onTheme).toHaveBeenCalledTimes(1);
  });

  it('applyTheme does not throw when storage throws', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('denied');
      },
    });
    expect(() => applyTheme('nord', { persist: true })).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('nord');
  });
});
