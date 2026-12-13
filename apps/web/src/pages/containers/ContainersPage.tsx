import {
  containerKey,
  type ContainerAction,
  type ContainerSeries,
  type ContainerSummary,
  type MetricsSnapshot,
} from '@sd/shared';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorNotice } from '../../components/ErrorNotice';
import { StatusDot } from '../../components/glass/StatusDot';
import { Sparkline } from '../../components/glass/Sparkline';
import { Window } from '../../components/glass/Window';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/ui/button';
import { api } from '../../lib/api';
import { formatBytes, formatRate } from '../../lib/format';
import { useChannel, useChannelError } from '../../lib/ws';
import {
  containerTone,
  formatPercent,
  seriesValues,
  useContainerHistory,
} from '../../lib/containers';
import { groupContainers, label, STANDALONE, type ContainerGroup } from './groups';
import { LoadWindow } from './LoadWindow';

/** Looks like a small default Button. */
const LINK_BUTTON =
  'inline-flex h-7 items-center justify-center rounded-md bg-s0 px-2.5 text-xs font-semibold text-tx ' +
  'transition-colors duration-150 hover:bg-s1 touch:h-11 touch:px-3.5';

// Start and restart return before the service is up: say it is under way.
const DONE: Record<ContainerAction, string> = {
  start: 'Starting…',
  stop: 'Stopped',
  restart: 'Restarting…',
};

const run = (id: string, action: ContainerAction) =>
  api(`/api/containers/${encodeURIComponent(id)}/${action}`, { method: 'POST' });

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

// Name, status, cpu, ram, net ↓, net ↑, actions; shared by the rows and their header.
const ROW_COLS = 'md:grid-cols-[minmax(0,1fr)_minmax(0,160px)_56px_64px_80px_80px_272px]';

const rate = (v: number | null) => (v === null ? '—' : formatRate(v));

function ContainerRow({
  container: c,
  series,
}: {
  container: ContainerSummary;
  series: ContainerSeries | undefined;
}) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const running = c.state === 'running';
  const name = label(c);
  const cpuValues = seriesValues(series, 'cpu');
  const memValues = seriesValues(series, 'memBytes');

  const act = async (action: ContainerAction) => {
    setPending(true);
    try {
      await run(c.id, action);
      toast(DONE[action]);
    } finally {
      setPending(false);
    }
  };
  // Buttons report failures in a toast; the stop dialog shows its own.
  const actWithToast = (action: ContainerAction) =>
    void act(action).catch((err: unknown) => toast(message(err), 'bad'));

  return (
    <li
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-md p-2 transition-colors duration-150 hover:bg-s0/60 ${ROW_COLS} md:gap-y-0`}
    >
      <span className="flex min-w-0 items-center gap-2.5" title={c.name}>
        <StatusDot tone={containerTone(c)} />
        <span className="sr-only">{running ? 'Running:' : 'Not running:'}</span>
        <span className="truncate text-sm font-semibold">{name}</span>
      </span>
      <span className="col-start-2 row-start-1 text-right text-[13px] text-sub tabular-nums md:col-start-4">
        <span className="md:hidden">ram </span>
        {c.memoryBytes === null ? '—' : formatBytes(c.memoryBytes)}
      </span>
      <span className="col-span-full row-start-2 truncate pl-[18px] text-xs text-sub md:col-span-1 md:col-start-2 md:row-start-1 md:pl-0 md:text-[13px]">
        {c.status}
      </span>
      <div className="col-span-full row-start-3 flex justify-between gap-2 pl-[18px] text-xs text-sub tabular-nums md:contents md:pl-0 md:text-[13px]">
        <span aria-label="cpu" className="md:col-start-3 md:row-start-1 md:text-right">
          <span className="md:hidden">cpu </span>
          {formatPercent(c.cpuPercent)}
        </span>
        <span aria-label="↓ rx" className="md:col-start-5 md:row-start-1 md:text-right">
          ↓ {rate(c.rxBps)}
        </span>
        <span aria-label="↑ tx" className="md:col-start-6 md:row-start-1 md:text-right">
          ↑ {rate(c.txBps)}
        </span>
      </div>
      {cpuValues.length > 0 || memValues.length > 0 ? (
        <div className="col-span-full row-start-4 grid grid-cols-2 gap-3 pl-[18px] md:row-start-2 md:pl-0">
          {cpuValues.length > 0 && (
            <Sparkline values={cpuValues} height={20} label={`${series!.label}: cpu, last 24 h`} />
          )}
          {memValues.length > 0 && (
            <Sparkline
              values={memValues}
              height={20}
              color="var(--ok)"
              label={`${series!.label}: memory, last 24 h`}
            />
          )}
        </div>
      ) : null}
      <div className="col-span-full row-start-5 mt-1.5 flex gap-2 *:flex-1 md:col-span-1 md:col-start-7 md:row-start-1 md:mt-0 md:gap-1.5 md:*:flex-none">
        <Link to={`/logs/${encodeURIComponent(c.id)}`} className={LINK_BUTTON}>
          Logs
        </Link>
        <Button size="sm" disabled={pending} onClick={() => actWithToast('restart')}>
          Restart
        </Button>
        {!running ? (
          <Button size="sm" disabled={pending} onClick={() => actWithToast('start')}>
            Start
          </Button>
        ) : (
          !c.protected && (
            <ConfirmDialog
              trigger={
                <Button size="sm" disabled={pending}>
                  Stop
                </Button>
              }
              title={`Stop ${name}?`}
              description="The container will stop. You can start it again here."
              confirmLabel="Stop"
              tone="danger"
              onConfirm={() => act('stop')}
            />
          )
        )}
      </div>
    </li>
  );
}

function Group({
  group,
  index,
  history,
}: {
  group: ContainerGroup;
  index: number;
  history: Map<string, ContainerSeries>;
}) {
  const running = group.containers.filter((c) => c.state === 'running').length;
  return (
    <Window
      title={group.project ?? STANDALONE}
      actions={
        <span className="text-[12px] text-mut tabular-nums">
          {running} of {group.containers.length}
        </span>
      }
      index={index}
    >
      <div
        aria-hidden="true"
        className={`-mx-2 hidden gap-x-3 px-2 pb-1 text-[12px] text-mut md:grid ${ROW_COLS}`}
      >
        <span />
        <span>status</span>
        <span className="text-right">cpu</span>
        <span className="text-right">ram</span>
        <span className="text-right">net ↓</span>
        <span className="text-right">net ↑</span>
      </div>
      <ul className="-mx-2 flex flex-col gap-1 md:gap-0.5">
        {group.containers.map((c) => (
          <ContainerRow key={c.id} container={c} series={history.get(containerKey(c))} />
        ))}
      </ul>
    </Window>
  );
}

export function ContainersPage() {
  const containers = useChannel<ContainerSummary[]>('containers');
  const metrics = useChannel<MetricsSnapshot>('metrics');
  const error = useChannelError('containers');
  const historyData = useContainerHistory().data;
  const history = useMemo(() => new Map((historyData ?? []).map((s) => [s.key, s])), [historyData]);

  return (
    <div className="flex flex-col gap-4 px-4 py-4 lg:gap-[22px] lg:px-6 lg:py-6">
      <h1 className="sr-only">Containers</h1>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {!containers ? (
        !error && (
          <Window title="~/containers">
            <p className="text-[13px] text-sub">Loading containers…</p>
          </Window>
        )
      ) : containers.length === 0 ? (
        <Window title="~/containers">
          <p className="text-sub">No containers. Start the project with docker compose.</p>
        </Window>
      ) : (
        <>
          <LoadWindow containers={containers} cores={metrics?.cpu.cores ?? null} index={1} />
          {groupContainers(containers).map((g, i) => (
            <Group key={g.project ?? ''} group={g} index={i + 2} history={history} />
          ))}
        </>
      )}
    </div>
  );
}
