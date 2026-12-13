import type { PackPlayerStats } from '@sd/shared';
import { Window } from '../../../components/glass/Window';
import { formatHours } from '../../../lib/packs';

/** Hours per player with bars; the leader fills the bar. A nick selects the player card. */
export function Leaderboard({
  players,
  onPlayer,
  index,
  className,
}: {
  players: PackPlayerStats[];
  onPlayer: (uuid: string) => void;
  index?: number;
  className?: string;
}) {
  const max = Math.max(0, ...players.map((p) => p.hours));
  return (
    <Window title="~/leaderboard · hours played" index={index} className={className}>
      {players.length === 0 ? (
        <p className="text-[13px] text-mut">nobody played in this pack</p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {players.map((p, i) => (
            <li
              key={p.uuid}
              className="grid grid-cols-[1.25rem_minmax(0,7.5rem)_minmax(0,1fr)_3.5rem] items-center gap-x-2.5"
            >
              <span className="text-[12px] text-mut tabular-nums">{i + 1}</span>
              <button
                type="button"
                onClick={() => onPlayer(p.uuid)}
                className="truncate text-left text-[13px] font-semibold transition-colors duration-150 hover:text-ac touch:min-h-11"
              >
                {p.name}
              </button>
              <span aria-hidden className="h-2 rounded-[2px] bg-s0">
                <i
                  className="block h-full rounded-[2px] bg-ac"
                  style={{ width: `${max > 0 ? Math.max(2, (p.hours / max) * 100) : 0}%` }}
                />
              </span>
              <span className="text-right text-[12px] text-sub tabular-nums">
                {formatHours(p.hours)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Window>
  );
}
