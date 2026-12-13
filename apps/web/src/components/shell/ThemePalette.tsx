import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { applyTheme, readStoredTheme, THEMES, type ThemeId } from '../../lib/theme';
import { cn } from '../../lib/cn';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';

export function useThemePaletteHotkeys(setOpen: (open: boolean) => void): void {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
        return;
      }
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (document.querySelector('[role=dialog]')) return;
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  // The persisted theme at the moment of opening: the ✓ mark and the revert target.
  const current = useMemo<ThemeId>(() => readStoredTheme(), []);
  const committed = useRef(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      THEMES.findIndex((t) => t.id === current),
    ),
  );

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return THEMES.filter((t) => t.name.includes(q));
  }, [query]);
  const activeId = items[active]?.id;

  useEffect(() => {
    applyTheme(activeId ?? current);
  }, [activeId, current]);

  useEffect(
    () => () => {
      if (!committed.current) applyTheme(current);
    },
    [current],
  );

  const choose = (id: ThemeId) => {
    committed.current = true;
    applyTheme(id, { persist: true });
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + items.length) % items.length);
    } else if (e.key === 'Enter' && activeId) {
      e.preventDefault();
      choose(activeId);
    }
  };

  return (
    <>
      <DialogTitle className="sr-only">Themes</DialogTitle>
      <DialogDescription className="sr-only">Choose a colour theme</DialogDescription>
      <input
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="theme…"
        aria-label="theme"
        role="combobox"
        aria-expanded
        aria-controls="theme-palette-list"
        aria-activedescendant={activeId ? `theme-opt-${activeId}` : undefined}
        className="w-full rounded-lg border border-line bg-transparent px-3 py-2 outline-none"
      />
      <ul id="theme-palette-list" role="listbox" className="flex flex-col gap-1">
        {items.map((t, i) => (
          <li
            key={t.id}
            id={`theme-opt-${t.id}`}
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => choose(t.id)}
            className={cn(
              'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2',
              i === active && 'bg-line/40',
            )}
          >
            <span className="flex-1">{t.name}</span>
            <span aria-hidden className="flex gap-1">
              {t.dots.map((c) => (
                <span
                  key={c}
                  className="size-3 rounded-full border border-line"
                  style={{ background: c }}
                />
              ))}
            </span>
            <span aria-hidden className="w-4 text-center">
              {t.id === current ? '✓' : ''}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ThemePalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <PaletteBody onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
