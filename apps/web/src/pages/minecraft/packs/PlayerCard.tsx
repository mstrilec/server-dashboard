import type { PackPlayerStats } from '@sd/shared';
import type { ReactNode } from 'react';
import { Window } from '../../../components/glass/Window';
import { formatHours, formatPackDate } from '../../../lib/packs';
import { groupThousands } from '../../../lib/smart';

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-1.5">
      <dt className="text-mut">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

const km = (n: number) => `${groupThousands(n)} km`;

/** Stats of one player of the pack. */
export function PlayerCard({
  player,
  tz,
  index,
  className,
}: {
  player: PackPlayerStats;
  tz: string;
  index?: number;
  className?: string;
}) {
  return (
    <Window title={`~/player · ${player.name}`} index={index} className={className}>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
        <Stat label="time">{formatHours(player.hours)}</Stat>
        <Stat label="deaths">{groupThousands(player.deaths)}</Stat>
        <Stat label="mobs">{groupThousands(player.mobKills)}</Stat>
        <Stat label="mined">{groupThousands(player.blocksMined)}</Stat>
        <Stat label="walked">{km(player.walkedKm)}</Stat>
        <Stat label="flown">{km(player.flownKm)}</Stat>
        <Stat label="advancements">{groupThousands(player.advancements)}</Stat>
        <Stat label="last seen">
          {player.lastSeen === null ? '—' : formatPackDate(player.lastSeen, tz)}
        </Stat>
      </dl>
    </Window>
  );
}
