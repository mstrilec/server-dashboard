import { NavLink } from 'react-router';
import { cn } from '../../lib/cn';
import type { ShellTab } from './types';

export function Dock({ tabs }: { tabs: readonly ShellTab[] }) {
  return (
    <nav
      aria-label="Dock"
      className="glass-bar fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line pb-[env(safe-area-inset-bottom)] lg:inset-x-auto lg:bottom-4 lg:left-1/2 lg:-translate-x-1/2 lg:rounded-2xl lg:border lg:px-2 lg:pb-0"
    >
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.to === '/'}
          className={({ isActive }) =>
            cn(
              'flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] transition-colors duration-150 lg:w-20',
              isActive ? 'text-ac' : 'text-mut hover:text-tx',
            )
          }
        >
          <tab.icon aria-hidden className="size-5" />
          <span>{tab.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
