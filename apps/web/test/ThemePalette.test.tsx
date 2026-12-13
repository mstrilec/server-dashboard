import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemePalette, useThemePaletteHotkeys } from '../src/components/shell/ThemePalette';
import { applyTheme } from '../src/lib/theme';

function Harness({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  useThemePaletteHotkeys(setOpen);
  return (
    <>
      <input aria-label="field" />
      <ThemePalette open={open} onOpenChange={setOpen} />
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  applyTheme('catppuccin');
});

describe('ThemePalette', () => {
  it('filters themes by name', async () => {
    render(<Harness initialOpen />);
    await userEvent.type(screen.getByPlaceholderText('theme…'), 'ro');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      expect.stringContaining('rosé pine'),
    ]);
  });

  it('saves the second theme on ArrowDown + Enter', async () => {
    render(<Harness initialOpen />);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(localStorage.getItem('strlts.theme')).toBe('rosepine');
    expect(document.documentElement.dataset.theme).toBe('rosepine');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('previews on hover and reverts on Escape without saving', async () => {
    render(<Harness initialOpen />);
    await userEvent.hover(screen.getByRole('option', { name: /nord/ }));
    expect(document.documentElement.dataset.theme).toBe('nord');
    await userEvent.keyboard('{Escape}');
    expect(document.documentElement.dataset.theme).toBe('catppuccin');
    expect(localStorage.getItem('strlts.theme')).toBeNull();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('marks the persisted theme with a check', () => {
    localStorage.setItem('strlts.theme', 'gruvbox');
    render(<Harness initialOpen />);
    expect(screen.getByRole('option', { name: /gruvbox/ })).toHaveTextContent('✓');
    expect(screen.getByRole('option', { name: /nord/ })).not.toHaveTextContent('✓');
  });

  it('opens on Ctrl+K', async () => {
    render(<Harness />);
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('opens on Escape, but not while typing in an input', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByLabelText('field'));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
