import type { McState } from '@sd/shared';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { StatusSquare } from '../../components/StatusSquare';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/cn';
import { formatBytes, formatUptime } from '../../lib/format';
import { plural } from '../overview/topology';

export type McAction = 'start' | 'stop' | 'restart';

/** Fixed by the Minecraft compose file (deploy/minecraft). */
const MC_PORT = 25588;

const STATUS_TEXT: Record<McState['status'], string> = {
  unknown: "Немає зв'язку з Docker",
  missing: 'Контейнер не створено',
  stopped: 'Зупинений',
  crashed: 'Впав',
  starting: 'Запускається…',
  running: 'Працює',
};

/** Re-render once in a while so the uptime keeps moving between state updates. */
function useNow(active: boolean, everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [active, everyMs]);
  return now;
}

/** 9.8 GB of 20 GB → «9.8 з 20 GB»; the unit is said once when both share it. */
export function memoryFact(used: number | null, limit: number | null): string {
  if (used === null) return '—';
  const u = formatBytes(used);
  if (limit === null) return u;
  const l = formatBytes(limit);
  const [uNum, uUnit] = u.split(' ');
  const [, lUnit] = l.split(' ');
  return uUnit === lUnit ? `${uNum} з ${l}` : `${u} з ${l}`;
}

function StatusLine({ mc }: { mc: McState }) {
  const now = useNow(mc.status === 'running');
  let text = STATUS_TEXT[mc.status];
  if (mc.status === 'running' && mc.startedAt) {
    text += ` ${formatUptime((now - Date.parse(mc.startedAt)) / 1000)}`;
  }
  const tone = mc.status === 'running' ? 'ok' : mc.status === 'crashed' ? 'bad' : 'off';
  return (
    <p className="flex items-center gap-[7px] text-[13px] whitespace-nowrap">
      <StatusSquare tone={tone} />
      <span
        className={cn(
          mc.status === 'running' && 'text-moss',
          mc.status === 'crashed' && 'text-red-text',
          mc.status !== 'running' && mc.status !== 'crashed' && 'text-mute',
        )}
      >
        {text}
      </span>
    </p>
  );
}

function Facts({ mc }: { mc: McState }) {
  const running = mc.status === 'running';
  const live = running || mc.status === 'starting';
  const facts: Array<[string, string]> = [
    ['TPS', running && mc.tps !== null ? mc.tps.toFixed(1) : '—'],
    // A stopped container has no live memory figure worth showing.
    ["Пам'ять", live ? memoryFact(mc.memoryBytes, mc.memoryLimitBytes) : '—'],
    ['Гравців', running ? (mc.max === null ? String(mc.online) : `${mc.online} з ${mc.max}`) : '—'],
    ['Порт', String(MC_PORT)],
  ];
  return (
    <dl className="flex flex-wrap gap-x-[22px] gap-y-1 text-[13px] text-mute">
      {facts.map(([k, v]) => (
        <div key={k} className="flex gap-1.5">
          <dt>{k}</dt>
          <dd className="font-semibold text-text tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function stopWhat(online: number): string {
  if (online === 0) return 'Світ збережеться. Запустити знову можна тут або на огляді.';
  return `Зараз у грі ${online} ${plural(online, 'гравець', 'гравці', 'гравців')}. Світ збережеться, їх від'єднає.`;
}

function restartWhat(online: number): string {
  const back = 'Сервер завантажиться знову за кілька хвилин.';
  if (online === 0) return `Світ збережеться. ${back}`;
  return `Зараз у грі ${online} ${plural(online, 'гравець', 'гравці', 'гравців')}, їх від'єднає. ${back}`;
}

function Actions({
  mc,
  pending,
  onAction,
  phone,
}: {
  mc: McState;
  pending: McAction | null;
  onAction: (action: McAction) => Promise<void>;
  phone: boolean;
}) {
  const busy = pending !== null;
  const size = phone ? 'h-12! w-full text-sm' : undefined;

  if (mc.status === 'stopped' || mc.status === 'crashed') {
    return (
      <Button
        variant="primary"
        className={size}
        disabled={busy}
        onClick={() => void onAction('start').catch(() => {})}
      >
        Запустити
      </Button>
    );
  }
  if (mc.status !== 'running' && mc.status !== 'starting') return null;

  // Starting: RCON is not up yet, so a restart waits for it. Stop stays available: a
  // broken RCON or a hung boot would otherwise leave the server stuck in «Запускається…».
  return (
    <>
      <ConfirmDialog
        trigger={
          <Button className={size} disabled={busy || mc.status !== 'running'}>
            Перезапустити
          </Button>
        }
        title="Перезапустити Minecraft?"
        description={restartWhat(mc.online)}
        confirmLabel="Перезапустити"
        tone="danger"
        onConfirm={() => onAction('restart')}
      />
      <ConfirmDialog
        trigger={
          <Button variant="primary" className={size} disabled={busy}>
            Зупинити
          </Button>
        }
        title="Зупинити Minecraft?"
        description={stopWhat(mc.online)}
        confirmLabel="Зупинити"
        tone="danger"
        onConfirm={() => onAction('stop')}
      />
    </>
  );
}

const hasFacts = (mc: McState) => mc.status !== 'missing' && mc.status !== 'unknown';

/** Title, state, start/stop/restart and the facts row; on a phone the buttons go full width. */
export function McHeader({
  mc,
  pending,
  onAction,
  phone,
}: {
  mc: McState;
  pending: McAction | null;
  onAction: (action: McAction) => Promise<void>;
  phone: boolean;
}) {
  const title = (
    <h1 className="font-display text-[22px] leading-tight font-bold whitespace-nowrap">
      All the Mods
    </h1>
  );

  if (phone) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          {title}
          <StatusLine mc={mc} />
        </div>
        <div className="grid grid-cols-1 gap-2 empty:hidden">
          <Actions mc={mc} pending={pending} onAction={onAction} phone />
        </div>
        {hasFacts(mc) && <Facts mc={mc} />}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3.5">
        {title}
        <StatusLine mc={mc} />
        <span className="flex-1" />
        <Actions mc={mc} pending={pending} onAction={onAction} phone={false} />
      </div>
      {hasFacts(mc) && <Facts mc={mc} />}
    </div>
  );
}
