import type { HistoryRange } from '@sd/shared';
import { useState } from 'react';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Window } from '../../components/glass/Window';
import { Segmented } from '../../components/ui/segmented';
import { formatDuration } from '../../lib/format';
import { usePlayerTotals } from '../../lib/history';

const RANGES = [
  { value: 'week', label: 'тиждень' },
  { value: 'month', label: 'місяць' },
  { value: 'all', label: 'увесь час' },
] as const;

/** Cells in a bar; the leader fills all of them. */
const SEGMENTS = 16;

function SegmentBar({ share }: { share: number }) {
  const filled = share > 0 ? Math.max(1, Math.round(share * SEGMENTS)) : 0;
  return (
    <span aria-hidden className="flex gap-[2px]">
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <i
          key={i}
          className="h-2 min-w-0 flex-1 rounded-[2px]"
          style={{ background: i < filled ? 'var(--ac)' : 'var(--s0)' }}
        />
      ))}
    </span>
  );
}

/** Hours per player over a week, a month or all time; a nick opens the player card. */
export function PlayerHours({
  onPlayer,
  index,
  className,
}: {
  onPlayer: (nick: string) => void;
  index?: number;
  className?: string;
}) {
  const [range, setRange] = useState<HistoryRange>('week');
  const totals = usePlayerTotals(range);
  const rows = [...(totals.data ?? [])].sort((a, b) => b.seconds - a.seconds);
  const max = rows[0]?.seconds ?? 0;

  return (
    <Window title="хто скільки грав" index={index} className={className}>
      <div className="flex flex-col gap-3">
        <Segmented
          value={range}
          onValueChange={setRange}
          options={RANGES}
          aria-label="період"
          className="self-start"
        />
        {totals.isPending ? (
          <p className="text-[13px] text-mut">завантажую…</p>
        ) : totals.isError ? (
          <ErrorNotice>{totals.error.message}</ErrorNotice>
        ) : rows.length === 0 ? (
          <p className="text-[13px] text-mut">за цей час ніхто не грав</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {rows.map((p) => (
              <li
                key={p.player}
                className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] items-center gap-x-3"
              >
                <button
                  type="button"
                  onClick={() => onPlayer(p.player)}
                  className="truncate text-left text-[13px] font-semibold transition-colors duration-150 hover:text-ac touch:min-h-11"
                >
                  {p.player}
                </button>
                <SegmentBar share={max > 0 ? p.seconds / max : 0} />
                <span className="text-right text-[12px] text-sub tabular-nums">
                  {formatDuration(p.seconds)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Window>
  );
}
