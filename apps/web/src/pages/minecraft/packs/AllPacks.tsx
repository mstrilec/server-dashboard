import type { PacksAll } from '@sd/shared';
import { Window } from '../../../components/glass/Window';
import { formatHours } from '../../../lib/packs';
import { useNow } from '../../../lib/time';
import { Awards } from './Awards';
import { HallOfFame } from './HallOfFame';
import { Timeline } from './Timeline';

/** The "all packs" view: totals, timeline, hall of fame, awards across the packs. */
export function AllPacks({ data, tz }: { data: Extract<PacksAll, { status: 'ok' }>; tz: string }) {
  const now = useNow(60_000);
  return (
    <>
      <Window title="~/all packs" index={1}>
        <dl aria-label="totals" className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
          <div className="flex gap-1.5">
            <dt className="text-mut">packs</dt>
            <dd className="tabular-nums">{data.totals.packs}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-mut">players</dt>
            <dd className="tabular-nums">{data.totals.players}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-mut">total</dt>
            <dd className="tabular-nums">{formatHours(data.totals.hours)}</dd>
          </div>
        </dl>
      </Window>
      <Timeline packs={data.packs} tz={tz} now={now} index={2} className="min-w-0" />
      <HallOfFame packs={data.packs} entries={data.hallOfFame} index={3} className="min-w-0" />
      <Awards awards={data.awards} title="~/awards across all packs" index={4} />
    </>
  );
}
