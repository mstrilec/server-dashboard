import { containerKey, type ContainerSummary } from '@sd/shared';
import { Bar } from '../../components/glass/Bar';
import { Window } from '../../components/glass/Window';
import { byLoad, formatPercent } from '../../lib/containers';
import { formatBytes } from '../../lib/format';

const LOAD_COLS = 'grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.4fr)]';

/** Who is eating resources: running containers by CPU (scale 0–100 % × cores), then memory. */
export function LoadWindow({
  containers,
  cores,
  index,
}: {
  containers: ContainerSummary[];
  cores: number | null;
  index?: number;
}) {
  const running = byLoad(containers.filter((c) => c.state === 'running'));
  if (running.length === 0) return null;
  const maxMem = Math.max(...running.map((c) => c.memoryBytes ?? 0));
  const scale = Math.max(1, cores ?? 1) * 100;

  return (
    <Window title="who eats resources" index={index}>
      <div
        aria-hidden="true"
        className={`${LOAD_COLS} hidden gap-x-3 pb-1.5 text-[12px] text-mut md:grid`}
      >
        <span>container</span>
        <span>cpu</span>
        <span>ram</span>
      </div>
      <ul className="flex flex-col gap-2.5">
        {running.map((c) => (
          <li
            key={c.id}
            className={`${LOAD_COLS} grid items-center gap-x-3 gap-y-1 max-md:grid-cols-2 max-md:[&>[data-name]]:col-span-full`}
          >
            <span data-name className="truncate text-[13px] font-semibold" title={c.name}>
              {containerKey(c)}
            </span>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Bar value={(c.cpuPercent ?? 0) / scale} label="cpu" />
              </div>
              <span className="w-14 text-right text-[12px] text-sub tabular-nums">
                {formatPercent(c.cpuPercent)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Bar
                  value={maxMem > 0 ? (c.memoryBytes ?? 0) / maxMem : 0}
                  tone="ok"
                  label="memory"
                />
              </div>
              <span className="w-16 text-right text-[12px] text-sub tabular-nums">
                {c.memoryBytes === null ? '—' : formatBytes(c.memoryBytes)}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </Window>
  );
}
