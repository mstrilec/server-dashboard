import { Boxes, Gamepad2, History, LayoutDashboard, ScrollText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useMediaQuery } from '../lib/use-media-query';
import { Button, type ButtonProps } from './ui/button';
import { Wallpaper } from './glass/Wallpaper';
import { Dock } from './shell/Dock';
import { SideNav } from './shell/SideNav';
import { ThemePalette, useThemePaletteHotkeys } from './shell/ThemePalette';
import { TopBar } from './shell/TopBar';
import type { ShellTab } from './shell/types';
import { useLogout } from './shell/useLogout';

export const TABS: readonly ShellTab[] = [
  { n: 1, to: '/', label: 'Огляд', icon: LayoutDashboard },
  { n: 2, to: '/minecraft', label: 'Minecraft', icon: Gamepad2 },
  { n: 3, to: '/containers', label: 'Контейнери', icon: Boxes },
  { n: 4, to: '/logs', label: 'Журнали', icon: ScrollText },
  { n: 5, to: '/history', label: 'Історія', icon: History },
];

/** Still used by the v1 Overview page until Task 7 replaces it. */
export function LogoutButton({
  variant = 'ghost',
  className,
}: {
  variant?: ButtonProps['variant'];
  className?: string;
}) {
  const { logout, pending } = useLogout();
  return (
    <Button
      variant={variant}
      size={variant === 'ghost' ? 'sm' : 'md'}
      disabled={pending}
      onClick={() => void logout()}
      className={className}
    >
      Вийти
    </Button>
  );
}

export function AppShell({
  world,
  character,
  children,
}: {
  world?: ReactNode;
  character?: ReactNode;
  children: ReactNode;
}) {
  const desktop = useMediaQuery('(min-width: 1024px)');
  const [paletteOpen, setPaletteOpen] = useState(false);
  useThemePaletteHotkeys(setPaletteOpen);

  return (
    <div className="min-h-dvh">
      <Wallpaper />
      <TopBar
        tabs={TABS}
        world={world}
        character={character}
        onOpenThemes={() => setPaletteOpen(true)}
      />
      {desktop && <SideNav tabs={TABS} onOpenThemes={() => setPaletteOpen(true)} />}
      <Dock tabs={TABS} />
      <main
        className={`flex min-h-dvh flex-col pt-14 pb-[calc(88px+env(safe-area-inset-bottom))] ${desktop ? 'pl-[200px]' : ''}`}
      >
        {children}
      </main>
      <ThemePalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
