import { NavLink } from 'react-router';
import { cn } from '../../lib/cn';

const TABS = [
  { to: '/minecraft', label: 'server' },
  { to: '/minecraft/packs', label: 'packs' },
] as const;

/** Sub-tabs of the Minecraft tab: the server controls and the pack stats. */
export function McTabs() {
  return (
    <nav aria-label="Minecraft sections" className="flex gap-1.5 px-4 pt-4 lg:px-6 lg:pt-6">
      {TABS.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end
          className={({ isActive }) =>
            cn(
              'rounded-md px-3 py-1.5 text-[13px] transition-colors duration-150 touch:min-h-11 touch:py-2.5',
              isActive ? 'bg-ac/15 text-ac' : 'text-mut hover:bg-line/40 hover:text-tx',
            )
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
