import {
  DOCKER_UNAVAILABLE_MESSAGE,
  type ContainerSummary,
  type McState,
  type TopologyNode,
} from '@sd/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorNotice } from '../../components/ErrorNotice';
import { StatusSquare, type StatusTone } from '../../components/StatusSquare';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/ui/button';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { formatBytes, formatUptime } from '../../lib/format';
import { useLogLines } from '../../lib/ws';
import { plural } from './topology';

const LOG_LINES = 200;
const LINK_BUTTON =
  'inline-flex h-9 items-center justify-center rounded-md bg-control px-3.5 text-[13px] font-semibold ' +
  'transition-colors duration-150 hover:bg-control-hover touch:h-11';

const restartContainer = (id: string) =>
  api(`/api/containers/${encodeURIComponent(id)}/restart`, { method: 'POST' });

export function containerTone(c: ContainerSummary): StatusTone {
  if (c.state === 'running') return 'ok';
  if (c.state === 'dead' || (c.state === 'exited' && c.exitCode !== 0)) return 'bad';
  return 'off';
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function ContainerRow({
  container,
  logging,
  onShowLog,
}: {
  container: ContainerSummary;
  logging: boolean;
  onShowLog: () => void;
}) {
  const toast = useToast();
  const restart = useMutation({
    mutationFn: () => restartContainer(container.id),
    onSuccess: () => toast('Перезапущено'),
    onError: (err) => toast(message(err), 'bad'),
  });
  const name = container.service ?? container.name;

  return (
    <>
      <button
        type="button"
        aria-pressed={logging}
        title="Показати лог"
        onClick={onShowLog}
        className={cn(
          'flex min-w-0 items-center gap-[7px] text-left transition-colors duration-150',
          logging ? 'text-lamp' : 'hover:text-lamp',
        )}
      >
        <StatusSquare tone={containerTone(container)} />
        <span className="truncate">{name}</span>
      </button>
      <span className="text-right text-mute tabular-nums">
        {container.memoryBytes === null ? '—' : formatBytes(container.memoryBytes)}
      </span>
      <Button
        size="sm"
        disabled={restart.isPending}
        onClick={() => {
          onShowLog();
          restart.mutate();
        }}
      >
        Перезапустити
      </Button>
    </>
  );
}

function LiveLog({ containerId, className }: { containerId: string; className?: string }) {
  const lines = useLogLines(containerId, LOG_LINES);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div
      ref={box}
      aria-label="Живий лог"
      className={cn(
        'overflow-auto rounded-md bg-console px-3 py-2.5 font-mono text-[11.5px] leading-[1.65] text-console-text',
        className,
      )}
    >
      {lines.length === 0 ? (
        <span className="text-console-dim">Поки що тихо</span>
      ) : (
        lines.map((line, i) => (
          <div key={i} className="break-all whitespace-pre-wrap">
            {line}
          </div>
        ))
      )}
    </div>
  );
}

function restartAllWhat(n: number): string {
  if (n === 1) return 'Контейнер перезапуститься';
  return `Усі ${n} ${plural(n, 'контейнер', 'контейнери', 'контейнерів')} перезапустяться по черзі`;
}

function ProjectPanel({
  node,
  containers,
  logClass,
}: {
  node: TopologyNode;
  containers: ContainerSummary[];
  logClass: string;
}) {
  const toast = useToast();
  const byId = new Map(containers.map((c) => [c.id, c]));
  const list = node.containerIds.flatMap((id) => byId.get(id) ?? []);
  const [picked, setPicked] = useState<string | null>(null);
  const logId = list.some((c) => c.id === picked) ? picked : (list[0]?.id ?? null);

  const restartAll = async () => {
    for (const c of list) await restartContainer(c.id);
    toast('Перезапущено');
  };

  if (list.length === 0) {
    return <p className="text-mute">Контейнерів немає. Запусти проєкт через docker compose.</p>;
  }

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2.5 gap-y-2 text-[13px]">
        {list.map((c) => (
          <ContainerRow
            key={c.id}
            container={c}
            logging={c.id === logId}
            onShowLog={() => setPicked(c.id)}
          />
        ))}
      </div>
      <ConfirmDialog
        trigger={<Button className="self-start">Перезапустити все</Button>}
        title={`Перезапустити ${node.label}?`}
        description={`${restartAllWhat(list.length)}. Кілька секунд сервіс може не відповідати.`}
        confirmLabel="Перезапустити все"
        tone="danger"
        onConfirm={restartAll}
      />
      {logId && (
        <>
          <LiveLog key={logId} containerId={logId} className={logClass} />
          <Link to={`/logs/${encodeURIComponent(logId)}`} className={cn(LINK_BUTTON, 'self-start')}>
            Відкрити всі логи
          </Link>
        </>
      )}
    </>
  );
}

export function StartMinecraftButton({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const toast = useToast();
  const start = useMutation({
    mutationFn: () => api('/api/minecraft/start', { method: 'POST' }),
    onSuccess: () => toast('Minecraft запускається'),
    onError: (err) => toast(message(err), 'bad'),
  });
  return (
    <Button variant="primary" size={size} disabled={start.isPending} onClick={() => start.mutate()}>
      Запустити
    </Button>
  );
}

const MC_STATUS: Record<McState['status'], string> = {
  unknown: "Немає зв'язку з Docker",
  missing: 'Контейнер не знайдено',
  stopped: 'Зупинений',
  crashed: 'Впав',
  starting: 'Запускається',
  running: 'Працює',
};

function mcUptime(mc: McState): string | null {
  if (mc.status !== 'running' || !mc.startedAt) return null;
  return formatUptime((Date.now() - Date.parse(mc.startedAt)) / 1000);
}

function MinecraftPanel({ mc }: { mc: McState | undefined }) {
  const toast = useToast();
  if (!mc) return <p className="text-mute">Чекаю на стан сервера…</p>;
  if (mc.status === 'unknown') return <ErrorNotice>{DOCKER_UNAVAILABLE_MESSAGE}</ErrorNotice>;

  const uptime = mcUptime(mc);
  const facts: Array<[string, string]> = [];
  if (mc.status === 'running') {
    facts.push(['Гравці', mc.max === null ? String(mc.online) : `${mc.online} з ${mc.max}`]);
    if (mc.tps !== null) facts.push(['TPS', mc.tps.toFixed(1)]);
    if (mc.memoryBytes !== null) facts.push(["Пам'ять", formatBytes(mc.memoryBytes)]);
  }
  const canStart = mc.status === 'stopped' || mc.status === 'crashed';
  const canStop = mc.status === 'running' || mc.status === 'starting';

  return (
    <>
      <p
        className={cn(
          'flex items-center gap-[7px] text-[13px]',
          mc.status === 'crashed' && 'text-red-text',
        )}
      >
        <StatusSquare
          tone={mc.status === 'running' ? 'ok' : mc.status === 'crashed' ? 'bad' : 'off'}
        />
        {uptime ? `${MC_STATUS[mc.status]} ${uptime}` : MC_STATUS[mc.status]}
      </p>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-mute">{k}</dt>
              <dd className="tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {(canStart || canStop) && (
        <div className="flex gap-2">
          {canStart && <StartMinecraftButton size="md" />}
          {canStop && (
            <ConfirmDialog
              trigger={<Button>Зупинити</Button>}
              title="Зупинити Minecraft?"
              description={
                mc.online > 0
                  ? `Зараз у грі ${mc.online} ${plural(mc.online, 'гравець', 'гравці', 'гравців')}. Світ збережеться, їх від'єднає.`
                  : 'Світ збережеться. Запустити знову можна тут або на вкладці Minecraft.'
              }
              confirmLabel="Зупинити"
              tone="danger"
              onConfirm={async () => {
                await api('/api/minecraft/stop', { method: 'POST' });
                toast('Зупинено');
              }}
            />
          )}
        </div>
      )}
      <Link to="/minecraft" className={cn(LINK_BUTTON, 'self-start')}>
        Відкрити вкладку Minecraft
      </Link>
    </>
  );
}

const LOG_HEIGHT = { aside: 'min-h-40 flex-1', block: 'h-56', inline: 'h-44' } as const;

/**
 * What the selected schema node holds. `aside` is the full-height desktop side
 * panel, `block` the same under the schema (768–1024px), `inline` sits under
 * the node in the phone tree, without a heading.
 */
export function NodePanel({
  node,
  containers,
  mc,
  layout,
}: {
  node: TopologyNode;
  containers: ContainerSummary[];
  mc: McState | undefined;
  layout: 'aside' | 'block' | 'inline';
}) {
  const titled = layout !== 'inline';
  const sub =
    node.kind === 'project'
      ? node.id.startsWith('container:')
        ? 'Окремий контейнер'
        : 'Docker Compose'
      : null;

  let body;
  if (node.kind === 'project') {
    body = <ProjectPanel node={node} containers={containers} logClass={LOG_HEIGHT[layout]} />;
  } else if (node.kind === 'minecraft') {
    body = <MinecraftPanel mc={mc} />;
  } else if (node.kind === 'planned') {
    body = <p className="text-mute">Заплановано, ще не встановлено.</p>;
  } else {
    body = <p>{node.description}</p>;
  }

  return (
    <section
      aria-label={node.label}
      className={cn('flex min-h-0 flex-col', titled ? 'flex-1 gap-3.5' : 'gap-3')}
    >
      {titled && (
        <div className="flex flex-col gap-1.5">
          <h2 className="font-display text-lg leading-snug font-bold">{node.label}</h2>
          {sub && <p className="text-[13px] text-mute">{sub}</p>}
        </div>
      )}
      {body}
    </section>
  );
}
