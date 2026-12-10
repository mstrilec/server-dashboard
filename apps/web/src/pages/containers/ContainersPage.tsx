import type { ContainerAction, ContainerSummary } from '@sd/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorNotice } from '../../components/ErrorNotice';
import { StatusSquare } from '../../components/StatusSquare';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/ui/button';
import { api } from '../../lib/api';
import { formatBytes } from '../../lib/format';
import { useChannel, useChannelError } from '../../lib/ws';
import { containerTone } from '../overview/NodePanel';
import { groupContainers, label, STANDALONE, type ContainerGroup } from './groups';

const LINK_BUTTON =
  'inline-flex h-7 items-center justify-center rounded-sm bg-control px-2.5 text-xs font-semibold ' +
  'transition-colors duration-150 hover:bg-control-hover touch:h-11 touch:px-3.5';

// Start and restart return before the service is up: say it is under way.
const DONE: Record<ContainerAction, string> = {
  start: 'Запускається…',
  stop: 'Зупинено',
  restart: 'Перезапускається…',
};

const run = (id: string, action: ContainerAction) =>
  api(`/api/containers/${encodeURIComponent(id)}/${action}`, { method: 'POST' });

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function ContainerRow({ container: c }: { container: ContainerSummary }) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const running = c.state === 'running';
  const name = label(c);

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
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-md p-2 transition-colors duration-150 hover:bg-raise-2/60 md:grid-cols-[minmax(0,1fr)_minmax(0,210px)_64px_272px] md:gap-y-0">
      <span className="flex min-w-0 items-center gap-2.5" title={c.name}>
        <StatusSquare tone={containerTone(c)} label={running ? 'Працює' : 'Не працює'} />
        <span className="truncate text-sm font-semibold">{name}</span>
      </span>
      <span className="col-start-2 row-start-1 text-right text-[13px] text-mute tabular-nums md:col-start-3">
        {c.memoryBytes === null ? '—' : formatBytes(c.memoryBytes)}
      </span>
      <span className="col-span-full row-start-2 truncate pl-[18px] text-xs text-mute md:col-span-1 md:col-start-2 md:row-start-1 md:pl-0 md:text-[13px]">
        {c.status}
      </span>
      <div className="col-span-full row-start-3 mt-1.5 flex gap-2 *:flex-1 md:col-span-1 md:col-start-4 md:row-start-1 md:mt-0 md:gap-1.5 md:*:flex-none">
        <Link to={`/logs/${encodeURIComponent(c.id)}`} className={LINK_BUTTON}>
          Логи
        </Link>
        <Button size="sm" disabled={pending} onClick={() => actWithToast('restart')}>
          Перезапустити
        </Button>
        {!running ? (
          <Button size="sm" disabled={pending} onClick={() => actWithToast('start')}>
            Запустити
          </Button>
        ) : (
          !c.protected && (
            <ConfirmDialog
              trigger={
                <Button size="sm" disabled={pending}>
                  Зупинити
                </Button>
              }
              title={`Зупинити ${name}?`}
              description="Контейнер зупиниться, запустити його знову можна тут."
              confirmLabel="Зупинити"
              tone="danger"
              onConfirm={() => act('stop')}
            />
          )
        )}
      </div>
    </li>
  );
}

function Group({ group }: { group: ContainerGroup }) {
  const id = `group-${group.project ?? 'standalone'}`;
  const running = group.containers.filter((c) => c.state === 'running').length;
  return (
    <section aria-labelledby={id} className="rounded-xl bg-raise p-3.5 md:p-4">
      <h2 id={id} className="mb-2 flex justify-between gap-3 px-2 pt-1 text-sm font-semibold">
        {group.project ?? STANDALONE}
        <span className="font-normal text-mute tabular-nums">
          {running} з {group.containers.length}
        </span>
      </h2>
      <ul className="flex flex-col gap-1 md:gap-0.5">
        {group.containers.map((c) => (
          <ContainerRow key={c.id} container={c} />
        ))}
      </ul>
    </section>
  );
}

export function ContainersPage() {
  const containers = useChannel<ContainerSummary[]>('containers');
  const error = useChannelError('containers');

  return (
    <div className="flex flex-col gap-4 px-4 pt-1 pb-6 md:gap-[18px] md:px-[26px] md:py-5">
      <h1 className="font-display text-[22px] leading-tight font-bold">Контейнери</h1>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {!containers ? (
        !error && <p className="text-[13px] text-mute">Завантажую контейнери…</p>
      ) : containers.length === 0 ? (
        <p className="text-mute">Контейнерів немає. Запусти проєкт через docker compose.</p>
      ) : (
        groupContainers(containers).map((g) => <Group key={g.project ?? ''} group={g} />)
      )}
    </div>
  );
}
