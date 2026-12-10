import type { MetricsSnapshot } from '@sd/shared';
import { Cells } from '../../components/Cells';

const GB = 1024 ** 3;
const NONE = '—';

interface Reading {
  label: string;
  /** Desktop text, e.g. «2.4 з 31 GB». */
  value: string;
  /** Phone text, shorter, e.g. «2.4 GB». */
  short: string;
  share: number | null;
}

const ratio = (used: number, total: number) => (total > 0 ? used / total : null);

function readings(m: MetricsSnapshot | undefined): Reading[] {
  const cpu = m ? Math.round(m.cpu.percent) : null;
  const mem = m?.memory;
  const disk = m?.disk;
  const temp = m?.temperatureC ?? null;
  // Like df: the root reserve is neither used nor available.
  const diskShare = disk ? ratio(disk.usedBytes, disk.usedBytes + disk.availBytes) : null;

  return [
    {
      label: 'CPU',
      value: cpu === null ? NONE : `${cpu} %`,
      short: cpu === null ? NONE : `${cpu} %`,
      share: m ? m.cpu.percent / 100 : null,
    },
    {
      label: "Пам'ять",
      value: mem
        ? `${(mem.usedBytes / GB).toFixed(1)} з ${Math.round(mem.totalBytes / GB)} GB`
        : NONE,
      short: mem ? `${(mem.usedBytes / GB).toFixed(1)} GB` : NONE,
      share: mem ? ratio(mem.usedBytes, mem.totalBytes) : null,
    },
    {
      label: 'Диск',
      value: disk
        ? `${Math.round(disk.usedBytes / GB)} з ${Math.round(disk.totalBytes / GB)} GB`
        : NONE,
      short: diskShare === null ? NONE : `${Math.round(diskShare * 100)} %`,
      share: diskShare,
    },
    {
      label: 'Температура',
      value: temp === null ? NONE : `${Math.round(temp)} °C`,
      short: temp === null ? NONE : `${Math.round(temp)} °C`,
      // 0–100 °C onto the cells: 35 °C fills a third, 85 °C (throttling) almost all.
      share: temp === null ? null : temp / 100,
    },
  ];
}

/** Four hardware readings: a row of columns on desktop, stacked rows on a phone. */
export function Meters({
  metrics,
  layout,
}: {
  metrics: MetricsSnapshot | undefined;
  layout: 'columns' | 'rows';
}) {
  const list = readings(metrics);

  if (layout === 'rows') {
    return (
      <div className="flex flex-col gap-2.5">
        {list.map((r) => (
          <div
            key={r.label}
            className="grid grid-cols-[84px_minmax(0,1fr)_56px] items-center gap-2 text-xs"
          >
            <span className="text-mute">{r.label}</span>
            <Cells value={r.share} count={20} label={r.label} />
            <span className="text-right font-medium tabular-nums">{r.short}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-4 gap-[22px]">
      {list.map((r) => (
        <div key={r.label}>
          <div className="mb-[7px] flex items-baseline justify-between gap-2 text-[13px] text-mute">
            <span>{r.label}</span>
            <b className="font-semibold whitespace-nowrap text-text tabular-nums">{r.value}</b>
          </div>
          <Cells value={r.share} label={r.label} />
        </div>
      ))}
    </div>
  );
}
