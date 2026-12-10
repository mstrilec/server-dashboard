import type { MetricsSnapshot } from '@sd/shared';
import { Globe } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { cn } from '../../lib/cn';
import { formatBarClock, UI_TZ, useNow } from '../../lib/time';
import { useMediaQuery } from '../../lib/use-media-query';
import { useChannel, useConnection } from '../../lib/ws';
import type { ShellTab } from './types';

const pct = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—';

function Stats() {
  const connection = useConnection();
  const m = useChannel<MetricsSnapshot>('metrics');
  if (connection === 'reconnecting') {
    return <span role="status">відновлюю з'єднання…</span>;
  }
  if (!m) return null;
  return (
    <>
      <span>cpu {Math.round(m.cpu.percent)}%</span>
      <span>ram {pct(m.memory.usedBytes, m.memory.totalBytes)}</span>
      <span>disk {m.disk ? pct(m.disk.usedBytes, m.disk.usedBytes + m.disk.availBytes) : '—'}</span>
      <span>{m.temperatureC === null ? '—' : `${Math.round(m.temperatureC)}°C`}</span>
    </>
  );
}

/** `world` and `character` are filled by later tasks (world indicator, mood sprite). */
export function TopBar({
  tabs,
  world,
  character,
}: {
  tabs: readonly ShellTab[];
  world?: ReactNode;
  character?: ReactNode;
}) {
  const now = useNow();
  const wide = useMediaQuery('(min-width: 768px)');
  const clock = <time className="text-tx tabular-nums">{formatBarClock(now, UI_TZ)}</time>;

  return (
    <header className="glass-bar fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-4 border-b border-line px-4 text-[13px] text-sub">
      <Link to="/" className="font-bold text-tx">
        strlts
      </Link>
      {wide ? (
        <>
          <nav aria-label="Воркспейси" className="flex gap-1">
            {tabs.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.to === '/'}
                aria-label={tab.label}
                className={({ isActive }) =>
                  cn(
                    'grid size-7 place-items-center rounded-md text-xs transition-colors duration-150',
                    isActive ? 'bg-ac text-bg' : 'text-mut hover:text-tx',
                  )
                }
              >
                {tab.n}
              </NavLink>
            ))}
          </nav>
          <div className="flex flex-1 justify-center">{clock}</div>
          <div className="flex items-center gap-4">
            <Stats />
            {world}
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-1 justify-center">{clock}</div>
          {character}
          {world ?? <Globe aria-hidden className="size-4 text-mut" />}
        </>
      )}
    </header>
  );
}
