import type { PackSummary } from '@sd/shared';
import { Window } from '../../../components/glass/Window';
import { formatPackDate, PACK_COLORS } from '../../../lib/packs';

/** Packs with a period, oldest first; the colour follows this order. */
export function chronological(packs: PackSummary[]): PackSummary[] {
  return packs
    .filter((p) => p.period !== null)
    .sort(
      (a, b) =>
        a.period!.start - b.period!.start ||
        a.id.localeCompare(b.id, 'en', { sensitivity: 'base' }),
    );
}

export function packColor(packs: PackSummary[], id: string): string {
  const i = chronological(packs).findIndex((p) => p.id === id);
  return PACK_COLORS[Math.max(0, i) % PACK_COLORS.length]!;
}

/** Bars of every pack with a period on one time axis; a running pack ends at `now`. */
export function Timeline({
  packs,
  tz,
  now,
  index,
  className,
}: {
  packs: PackSummary[];
  tz: string;
  now: number;
  index?: number;
  className?: string;
}) {
  const sorted = chronological(packs);
  const first = sorted[0]?.period?.start ?? now;
  const endOf = (p: PackSummary) => p.period!.end ?? now;
  const last = Math.max(now, ...sorted.map(endOf));
  const span = Math.max(1, last - first);

  return (
    <Window title="~/timeline" index={index} className={className}>
      {sorted.length === 0 ? (
        <p className="text-[13px] text-mut">no pack has a known period</p>
      ) : (
        <>
          <ul aria-label="pack timeline" className="relative h-[30px]">
            {sorted.map((p) => {
              const left = ((p.period!.start - first) / span) * 100;
              const width = Math.max(1.5, ((endOf(p) - p.period!.start) / span) * 100);
              return (
                <li
                  key={p.id}
                  title={`${p.id}: ${formatPackDate(p.period!.start, tz)} – ${p.period!.end === null ? 'now' : formatPackDate(p.period!.end, tz)}`}
                  className="absolute top-1 h-[22px] overflow-hidden rounded-[5px] px-1.5 text-[11px] leading-[22px] whitespace-nowrap text-bg"
                  style={{
                    left: `${left}%`,
                    width: `${Math.min(width, 100 - left)}%`,
                    background: packColor(packs, p.id),
                  }}
                >
                  {p.id}
                </li>
              );
            })}
          </ul>
          <div className="flex justify-between text-[11px] text-mut">
            <span>{formatPackDate(first, tz)}</span>
            <span>now</span>
          </div>
        </>
      )}
    </Window>
  );
}
