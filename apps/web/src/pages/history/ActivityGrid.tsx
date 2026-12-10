import { useEffect, useRef } from 'react';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Window } from '../../components/glass/Window';
import { cn } from '../../lib/cn';
import { formatDuration } from '../../lib/format';
import { activityLevel, activityWeeks, useActivity } from '../../lib/history';
import { formatDayShort } from '../../lib/time';

/** Level 1–4 → share of the accent; level 0 is the empty surface. */
const LEVEL_BG = [
  'var(--s0)',
  'color-mix(in srgb, var(--ac) 20%, transparent)',
  'color-mix(in srgb, var(--ac) 40%, transparent)',
  'color-mix(in srgb, var(--ac) 65%, transparent)',
  'var(--ac)',
] as const;

const WEEKDAYS = ['пн', '', 'ср', '', 'пт', '', ''] as const;

/** Days × weeks of play time; a day filters the chat and the event feed, a second click clears. */
export function ActivityGrid({
  selectedDay,
  onSelectDay,
  index,
  className,
}: {
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  index?: number;
  className?: string;
}) {
  const activity = useActivity();
  const scroller = useRef<HTMLDivElement>(null);
  const days = activity.data ?? [];
  const weeks = activityWeeks(days);
  const max = Math.max(0, ...days.map((d) => d.seconds));

  // The newest weeks are on the right: show them first on a narrow screen.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [weeks.length]);

  let body;
  if (activity.isPending) body = <p className="text-[13px] text-mut">завантажую…</p>;
  else if (activity.isError) body = <ErrorNotice>{activity.error.message}</ErrorNotice>;
  else if (weeks.length === 0) body = <p className="text-[13px] text-mut">даних ще немає</p>;
  else
    body = (
      <div ref={scroller} className="overflow-x-auto pb-1">
        <div className="flex w-max gap-[3px]">
          <div aria-hidden className="mr-1 grid grid-rows-7 gap-[3px] text-[10px] text-mut">
            {WEEKDAYS.map((d, i) => (
              <span key={i} className="flex h-3.5 items-center leading-none">
                {d}
              </span>
            ))}
          </div>
          {weeks.map((week, w) => (
            <div key={w} className="grid grid-rows-7 gap-[3px]">
              {week.map((cell, i) => {
                if (!cell) return <span key={i} className="size-3.5" />;
                const label = `${formatDayShort(cell.day)}: ${formatDuration(cell.seconds)}`;
                const selected = cell.day === selectedDay;
                return (
                  <button
                    key={cell.day}
                    type="button"
                    aria-label={label}
                    title={label}
                    aria-pressed={selected}
                    onClick={() => onSelectDay(selected ? null : cell.day)}
                    className={cn(
                      'size-3.5 rounded-[3px] transition-transform duration-150 hover:scale-110',
                      selected && 'outline-2 outline-offset-1 outline-tx',
                    )}
                    style={{ background: LEVEL_BG[activityLevel(cell.seconds, max)] }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );

  return (
    <Window title="активність" index={index} className={className}>
      {body}
    </Window>
  );
}
