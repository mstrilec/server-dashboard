import type { MetricsSnapshot, SmartReport } from '@sd/shared';
import type { ReactNode } from 'react';
import { Bar } from '../../components/glass/Bar';
import { Sparkline } from '../../components/glass/Sparkline';
import { Window } from '../../components/glass/Window';
import { useRecent } from '../../lib/use-recent';
import { SmartRow } from './SmartRow';

const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const pct = (s: number | null) => (s === null ? '—' : `${Math.round(s * 100)}%`);

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <span className="font-bold">{label}</span>
      <strong className="text-[18px] font-medium text-ac tabular-nums">{value}</strong>
    </div>
  );
}

/** CPU with a one-minute sparkline (one point per snapshot), RAM and root disk. */
export function HostWindow({
  metrics,
  smart,
  index,
  className,
}: {
  metrics: MetricsSnapshot | undefined;
  smart?: SmartReport | undefined;
  index?: number;
  className?: string;
}) {
  const cpu = useRecent(metrics?.at, metrics?.cpu.percent, 60);
  const ram = metrics ? share(metrics.memory.usedBytes, metrics.memory.totalBytes) : null;
  // Like df: the root reserve is neither used nor available.
  const disk = metrics?.disk
    ? share(metrics.disk.usedBytes, metrics.disk.usedBytes + metrics.disk.availBytes)
    : null;

  return (
    <Window index={index} className={className}>
      <Metric label="cpu" value={metrics ? `${Math.round(metrics.cpu.percent)}%` : '—'} />
      <Sparkline values={cpu} max={100} height={46} label="cpu за останню хвилину" />
      <div className="mt-3.5">
        <Metric label="ram" value={pct(ram)} />
        <Bar value={ram ?? 0} label="ram" />
      </div>
      <div className="mt-3.5">
        <Metric label="disk /" value={pct(disk)} />
        <Bar value={disk ?? 0} label="disk /" />
      </div>
      {smart && <SmartRow smart={smart} />}
    </Window>
  );
}
