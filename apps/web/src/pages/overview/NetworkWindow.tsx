import type { MetricsSnapshot } from '@sd/shared';
import { Sparkline } from '../../components/glass/Sparkline';
import { Window } from '../../components/glass/Window';
import { formatRate } from '../../lib/format';
import { useRecent } from '../../lib/use-recent';

/** Upload and download right now, and their sum over the last minute. */
export function NetworkWindow({
  metrics,
  index,
  className,
}: {
  metrics: MetricsSnapshot | undefined;
  index?: number;
  className?: string;
}) {
  const net = metrics?.network;
  const total = useRecent(metrics?.at, net ? net.txBytesPerSec + net.rxBytesPerSec : undefined, 60);

  return (
    <Window index={index} className={className}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className="font-bold">мережа</span>
        <span className="flex gap-3 text-[12px] text-mut tabular-nums">
          <span>↑ {net ? formatRate(net.txBytesPerSec) : '—'}</span>
          <span>↓ {net ? formatRate(net.rxBytesPerSec) : '—'}</span>
        </span>
      </div>
      <Sparkline values={total} height={60} label="мережа за останню хвилину" />
    </Window>
  );
}
