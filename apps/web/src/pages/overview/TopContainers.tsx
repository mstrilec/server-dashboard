import type { ContainerSummary } from '@sd/shared';
import { Link } from 'react-router';
import { ErrorNotice } from '../../components/ErrorNotice';
import { StatusDot } from '../../components/glass/StatusDot';
import { Window } from '../../components/glass/Window';
import { byLoad, containerTone, formatPercent } from '../../lib/containers';
import { formatBytes } from '../../lib/format';

const SHOWN = 6;

/** The panel itself and the socket-proxy (protected) stay out; biggest CPU first, then memory. */
export function topByLoad(containers: ContainerSummary[]): ContainerSummary[] {
  return byLoad(containers.filter((c) => !c.protected)).slice(0, SHOWN);
}

export function TopContainers({
  containers,
  error,
  index,
  className,
}: {
  containers: ContainerSummary[];
  error: string | null;
  index?: number;
  className?: string;
}) {
  return (
    <Window
      title={
        <>
          ~/containers <span className="text-mut">· by cpu</span>
        </>
      }
      actions={
        <Link to="/containers" className="text-[12px] text-ac hover:underline">
          all containers
        </Link>
      }
      index={index}
      className={className}
    >
      {error ? (
        <ErrorNotice>{error}</ErrorNotice>
      ) : (
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="text-[12px] text-mut">
              <th scope="col" className="pb-1 text-left font-normal">
                container
              </th>
              <th scope="col" className="pr-3 pb-1 text-right font-normal">
                cpu
              </th>
              <th scope="col" className="pb-1 text-right font-normal">
                ram
              </th>
            </tr>
          </thead>
          <tbody>
            {topByLoad(containers).map((c) => (
              <tr key={c.id}>
                <td className="w-full max-w-0 truncate py-[5px] text-tx" title={c.name}>
                  <span className="mr-2.5 inline-flex align-[1px]">
                    <StatusDot tone={containerTone(c)} />
                  </span>
                  {c.name}
                </td>
                <td className="py-[5px] pr-3 text-right text-sub tabular-nums">
                  {formatPercent(c.cpuPercent)}
                </td>
                <td className="py-[5px] text-right text-sub tabular-nums">
                  {c.memoryBytes === null ? '—' : formatBytes(c.memoryBytes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Window>
  );
}
