import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { api } from '../lib/api';
import { cn } from '../lib/cn';
import { useIsDesktop } from '../lib/use-media-query';
import { useConnection, useSocketClient } from '../lib/ws';
import { StatusSquare } from './StatusSquare';
import { Button, type ButtonProps } from './ui/button';

const TABS = [
  { to: '/', label: 'Огляд', end: true },
  { to: '/minecraft', label: 'Minecraft', end: false },
  { to: '/containers', label: 'Контейнери', end: false },
  { to: '/logs', label: 'Журнали', end: false },
] as const;

export function LogoutButton({
  variant = 'ghost',
  className,
}: {
  variant?: ButtonProps['variant'];
  className?: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const socket = useSocketClient();
  const [pending, setPending] = useState(false);

  const logout = async () => {
    setPending(true);
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // Leave anyway: the login page is where the user wanted to be.
    }
    socket.close();
    queryClient.clear();
    navigate('/login', { replace: true });
  };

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

function StatusLine({ status }: { status?: ReactNode }) {
  const connection = useConnection();
  return (
    <div
      role="status"
      className="flex min-w-0 items-center gap-2 overflow-hidden text-[13px] whitespace-nowrap"
    >
      {connection === 'reconnecting' ? (
        <>
          <StatusSquare tone="off" />
          <span className="truncate">Відновлюю з'єднання…</span>
        </>
      ) : (
        status
      )}
    </div>
  );
}

export function AppShell({ status, children }: { status?: ReactNode; children: ReactNode }) {
  const desktop = useIsDesktop();

  if (desktop) {
    return (
      <div className="flex min-h-dvh flex-col">
        <header className="flex h-14 shrink-0 items-center gap-[26px] border-b border-line px-[26px] text-sm">
          <span className="mr-2.5 font-display text-base font-bold">strlts</span>
          <nav aria-label="Вкладки" data-placement="header" className="flex h-full gap-[26px]">
            {TABS.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  cn(
                    'relative flex items-center transition-colors duration-150',
                    isActive
                      ? 'text-text after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-lamp'
                      : 'text-mute hover:text-text',
                  )
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
          <span className="flex-1" />
          <StatusLine status={status} />
          <LogoutButton className="-mr-2.5" />
        </header>
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center gap-2.5 px-4 pt-[18px] pb-3">
        <span className="flex-1 font-display text-[15px] font-bold">strlts</span>
        <StatusLine status={status} />
      </header>
      <main className="flex flex-1 flex-col pb-[calc(57px+env(safe-area-inset-bottom))]">
        {children}
      </main>
      <nav
        aria-label="Вкладки"
        data-placement="bottom"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)]"
      >
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              cn(
                'flex h-14 items-center justify-center text-xs font-medium transition-colors duration-150',
                isActive ? 'text-lamp' : 'text-mute',
              )
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
