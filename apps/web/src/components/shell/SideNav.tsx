import { LogOut, Palette } from 'lucide-react';
import { NavLink } from 'react-router';
import { cn } from '../../lib/cn';
import type { ShellTab } from './types';
import { useLogout } from './useLogout';

const ITEM =
  'flex h-9 items-center gap-3 rounded-lg px-3 text-[13px] transition-colors duration-150';

export function SideNav({
  tabs,
  onOpenThemes,
}: {
  tabs: readonly ShellTab[];
  onOpenThemes: () => void;
}) {
  const { logout, pending } = useLogout();
  return (
    <nav
      aria-label="Menu"
      className="glass-bar fixed top-14 bottom-0 left-0 z-20 flex w-[200px] flex-col gap-1 border-r border-line p-3"
    >
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.to === '/'}
          className={({ isActive }) =>
            cn(ITEM, isActive ? 'bg-ac/15 text-ac' : 'text-sub hover:bg-line/40 hover:text-tx')
          }
        >
          <tab.icon aria-hidden className="size-4" />
          {tab.label}
        </NavLink>
      ))}
      <hr className="my-2 border-line" />
      <button
        type="button"
        onClick={onOpenThemes}
        className={cn(ITEM, 'text-sub hover:bg-line/40 hover:text-tx')}
      >
        <Palette aria-hidden className="size-4" />
        Themes
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => void logout()}
        className={cn(ITEM, 'text-sub hover:bg-line/40 hover:text-tx disabled:opacity-45')}
      >
        <LogOut aria-hidden className="size-4" />
        Log out
      </button>
    </nav>
  );
}
