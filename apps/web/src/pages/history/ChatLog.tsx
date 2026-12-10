import { useEffect, useState } from 'react';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Window } from '../../components/glass/Window';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { groupByDay, useChat, usePlayerTotals } from '../../lib/history';
import { formatClock, formatDayShort } from '../../lib/time';
import { DayChip } from './DayChip';

const SEARCH_DEBOUNCE_MS = 300;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

/** Chat history with text search and player / day filters; messages are plain text. */
export function ChatLog({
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
  const [search, setSearch] = useState('');
  const [player, setPlayer] = useState('');
  const q = useDebounced(search.trim(), SEARCH_DEBOUNCE_MS);
  const players = usePlayerTotals('all').data ?? [];
  const chat = useChat({ q, player: player || null, day });
  const messages = chat.data?.pages.flat() ?? [];

  let body;
  if (chat.isPending) body = <p className="text-[13px] text-mut">завантажую…</p>;
  else if (chat.isError) body = <ErrorNotice>{chat.error.message}</ErrorNotice>;
  else if (messages.length === 0) body = <p className="text-[13px] text-mut">повідомлень немає</p>;
  else
    body = (
      <div className="flex flex-col gap-2">
        {groupByDay(messages, tz).map((g) => (
          <section key={g.day} aria-label={formatDayShort(g.day)}>
            <h3 className="mb-0.5 text-[12px] text-mut">{formatDayShort(g.day)}</h3>
            <ul>
              {g.items.map((m) => (
                <li key={m.id} className="py-1 text-[13px] [overflow-wrap:anywhere]">
                  <span className="mr-2 text-mut tabular-nums">{formatClock(m.at, tz)}</span>
                  <button
                    type="button"
                    onClick={() => onPlayer(m.player)}
                    className="mr-1.5 font-semibold transition-colors duration-150 hover:text-ac"
                  >
                    {m.player}
                  </button>
                  <span className="text-sub">{m.text}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {chat.hasNextPage && (
          <Button
            size="sm"
            className="self-start"
            disabled={chat.isFetchingNextPage}
            onClick={() => void chat.fetchNextPage()}
          >
            ще
          </Button>
        )}
      </div>
    );

  return (
    <Window
      title="чат"
      actions={day && <DayChip day={day} onClear={onClearDay} />}
      index={index}
      className={className}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="search"
            aria-label="пошук у чаті"
            placeholder="пошук у чаті"
            value={search}
            maxLength={100}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
          />
          <select
            aria-label="гравець"
            value={player}
            onChange={(e) => setPlayer(e.target.value)}
            className="h-9 min-w-0 rounded-md border border-line bg-bg2 px-2 text-[13px] text-tx transition-colors duration-150 hover:border-mut touch:h-11 sm:w-40"
          >
            <option value="">усі гравці</option>
            {players.map((p) => (
              <option key={p.player} value={p.player}>
                {p.player}
              </option>
            ))}
          </select>
        </div>
        {body}
      </div>
    </Window>
  );
}
