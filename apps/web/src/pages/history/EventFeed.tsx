import type { HistoryEvent } from '@sd/shared';
import {
  LogIn,
  LogOut,
  Power,
  PowerOff,
  RotateCw,
  TriangleAlert,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Window } from '../../components/glass/Window';
import { Button } from '../../components/ui/button';
import { eventParts, groupByDay, useEventFeed } from '../../lib/history';
import { formatClock, formatDayShort } from '../../lib/time';
import { DayChip } from './DayChip';

const ICONS: Record<HistoryEvent['kind'], { icon: LucideIcon; color: string }> = {
  join: { icon: LogIn, color: 'var(--ok)' },
  leave: { icon: LogOut, color: 'var(--mut)' },
  advancement: { icon: Trophy, color: 'var(--warn)' },
  lag: { icon: TriangleAlert, color: 'var(--bad)' },
  server_start: { icon: Power, color: 'var(--ok)' },
  server_stop: { icon: PowerOff, color: 'var(--mut)' },
  restart: { icon: RotateCw, color: 'var(--info)' },
};

function EventRow({
  event,
  tz,
  onPlayer,
}: {
  event: HistoryEvent;
  tz: string;
  onPlayer: (nick: string) => void;
}) {
  const { player, text } = eventParts(event);
  const { icon: Icon, color } = ICONS[event.kind] ?? ICONS.restart;
  return (
    <li className="grid grid-cols-[16px_auto_minmax(0,1fr)] items-baseline gap-x-2.5 py-1 text-[13px]">
      <Icon aria-hidden className="size-3.5 self-center" style={{ color }} />
      <span className="text-mut tabular-nums">{formatClock(event.at, tz)}</span>
      <span className="[overflow-wrap:anywhere]">
        {player && (
          <>
            <button
              type="button"
              onClick={() => onPlayer(player)}
              className="font-semibold transition-colors duration-150 hover:text-ac"
            >
              {player}
            </button>{' '}
          </>
        )}
        <span className="text-sub">{text}</span>
      </span>
    </li>
  );
}

/** Joins, leaves, advancements, lags, starts and nightly restarts; newest first, "more" for older. */
export function EventFeed({
  tz,
  day,
  onClearDay,
  onPlayer,
  index,
  className,
}: {
  tz: string;
  day: string | null;
  onClearDay: () => void;
  onPlayer: (nick: string) => void;
  index?: number;
  className?: string;
}) {
  const feed = useEventFeed(day, tz);
  const events = feed.data?.pages.flat() ?? [];

  let body;
  if (feed.isPending) body = <p className="text-[13px] text-mut">loading…</p>;
  else if (feed.isError) body = <ErrorNotice>{feed.error.message}</ErrorNotice>;
  else if (events.length === 0)
    body = (
      <p className="text-[13px] text-mut">{day ? 'no events on this day' : 'no events yet'}</p>
    );
  else
    body = (
      <div className="flex flex-col gap-2">
        {groupByDay(events, tz).map((g) => (
          <section key={g.day} aria-label={formatDayShort(g.day)}>
            <h3 className="mb-0.5 text-[12px] text-mut">{formatDayShort(g.day)}</h3>
            <ul>
              {g.items.map((e) => (
                <EventRow key={e.id} event={e} tz={tz} onPlayer={onPlayer} />
              ))}
            </ul>
          </section>
        ))}
        {feed.hasNextPage && (
          <Button
            size="sm"
            className="self-start"
            disabled={feed.isFetchingNextPage}
            onClick={() => void feed.fetchNextPage()}
          >
            more
          </Button>
        )}
      </div>
    );

  return (
    <Window
      title="events"
      actions={day && <DayChip day={day} onClear={onClearDay} />}
      index={index}
      className={className}
    >
      {body}
    </Window>
  );
}
