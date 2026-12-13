import type { ReactNode } from 'react';
import type { PackSummary } from '@sd/shared';
import { Window } from '../../../components/glass/Window';
import { formatBytes } from '../../../lib/format';
import { formatHours, formatPackDate } from '../../../lib/packs';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-1.5">
      <dt className="text-mut">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

/** The facts line of one pack. */
export function PackFacts({
  pack,
  tz,
  index,
  className,
}: {
  pack: PackSummary;
  tz: string;
  index?: number;
  className?: string;
}) {
  const period = pack.period
    ? `${formatPackDate(pack.period.start, tz)} – ${pack.period.end === null ? 'now' : formatPackDate(pack.period.end, tz)}`
    : '—';
  return (
    <Window title={`~/${pack.id}`} index={index} className={className}>
      <dl aria-label="pack facts" className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
        <Fact label="period">{period}</Fact>
        <Fact label="loader">
          {pack.loader ? `${pack.loader.name} ${pack.loader.version}` : '—'}
        </Fact>
        <Fact label="mods">{pack.mods}</Fact>
        <Fact label="world">{pack.worldBytes === null ? '—' : formatBytes(pack.worldBytes)}</Fact>
        <Fact label="players">{pack.players}</Fact>
        <Fact label="total">{formatHours(pack.totalHours)}</Fact>
      </dl>
    </Window>
  );
}
