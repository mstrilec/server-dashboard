import type { WorldState } from '@sd/shared';
import { Boxes, Gamepad2, History, LayoutDashboard, ScrollText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useMood } from '../lib/mood';
import { useMediaQuery } from '../lib/use-media-query';
import { useChannel } from '../lib/ws';
import { PixelSprite } from './glass/PixelSprite';
import { Wallpaper } from './glass/Wallpaper';
import { Dock } from './shell/Dock';
import { SideNav } from './shell/SideNav';
import { ThemePalette, useThemePaletteHotkeys } from './shell/ThemePalette';
import { TopBar } from './shell/TopBar';
import { WorldBadge } from './shell/WorldBadge';
import type { ShellTab } from './shell/types';

export const TABS: readonly ShellTab[] = [
  { n: 1, to: '/', label: 'Огляд', icon: LayoutDashboard },
  { n: 2, to: '/minecraft', label: 'Minecraft', icon: Gamepad2 },
  { n: 3, to: '/containers', label: 'Контейнери', icon: Boxes },
  { n: 4, to: '/logs', label: 'Журнали', icon: ScrollText },
  { n: 5, to: '/history', label: 'Історія', icon: History },
];

/** The server's mood as a small character in the phone top bar. */
function MoodCharacter() {
  const { mood, caption } = useMood();
  return <PixelSprite mood={mood} scale={2} label={caption} />;
}

export function AppShell({ children }: { children: ReactNode }) {
  const world = useChannel<WorldState>('world');
  const desktop = useMediaQuery('(min-width: 1024px)');
  const [paletteOpen, setPaletteOpen] = useState(false);
  useThemePaletteHotkeys(setPaletteOpen);

  return (
    <div className="min-h-dvh">
      <Wallpaper />
      <TopBar
        tabs={TABS}
        world={<WorldBadge world={world} />}
        character={<MoodCharacter />}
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
