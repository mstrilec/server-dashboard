import type { ContainerAction, ContainerSummary } from '@sd/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorNotice } from '../../components/ErrorNotice';
import { StatusDot } from '../../components/glass/StatusDot';
import { Window } from '../../components/glass/Window';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/ui/button';
import { api } from '../../lib/api';
import { formatBytes } from '../../lib/format';
import { useChannel, useChannelError } from '../../lib/ws';
import { containerTone } from '../../lib/containers';
import { groupContainers, label, STANDALONE, type ContainerGroup } from './groups';

/** Looks like a small default Button. */
const LINK_BUTTON =
  'inline-flex h-7 items-center justify-center rounded-md bg-s0 px-2.5 text-xs font-semibold text-tx ' +
  'transition-colors duration-150 hover:bg-s1 touch:h-11 touch:px-3.5';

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
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-md p-2 transition-colors duration-150 hover:bg-s0/60 md:grid-cols-[minmax(0,1fr)_minmax(0,210px)_64px_272px] md:gap-y-0">
      <span className="flex min-w-0 items-center gap-2.5" title={c.name}>
        <StatusDot tone={containerTone(c)} />
        <span className="sr-only">{running ? 'Працює:' : 'Не працює:'}</span>
        <span className="truncate text-sm font-semibold">{name}</span>
      </span>
      <span className="col-start-2 row-start-1 text-right text-[13px] text-sub tabular-nums md:col-start-3">
        {c.memoryBytes === null ? '—' : formatBytes(c.memoryBytes)}
      </span>
      <span className="col-span-full row-start-2 truncate pl-[18px] text-xs text-sub md:col-span-1 md:col-start-2 md:row-start-1 md:pl-0 md:text-[13px]">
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

function Group({ group, index }: { group: ContainerGroup; index: number }) {
  const running = group.containers.filter((c) => c.state === 'running').length;
  return (
    <Window
      title={group.project ?? STANDALONE}
      actions={
        <span className="text-[12px] text-mut tabular-nums">
          {running} з {group.containers.length}
        </span>
      }
      index={index}
    >
      <ul className="-mx-2 flex flex-col gap-1 md:gap-0.5">
        {group.containers.map((c) => (
          <ContainerRow key={c.id} container={c} />
        ))}
      </ul>
    </Window>
  );
}

export function ContainersPage() {
  const containers = useChannel<ContainerSummary[]>('containers');
  const error = useChannelError('containers');

  return (
    <div className="flex flex-col gap-4 px-4 py-4 lg:gap-[22px] lg:px-6 lg:py-6">
      <h1 className="sr-only">Контейнери</h1>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {!containers ? (
        !error && (
          <Window title="~/контейнери">
            <p className="text-[13px] text-sub">Завантажую контейнери…</p>
          </Window>
        )
      ) : containers.length === 0 ? (
        <Window title="~/контейнери">
          <p className="text-sub">Контейнерів немає. Запусти проєкт через docker compose.</p>
        </Window>
      ) : (
        groupContainers(containers).map((g, i) => (
          <Group key={g.project ?? ''} group={g} index={i + 1} />
        ))
      )}
    </div>
  );
}
