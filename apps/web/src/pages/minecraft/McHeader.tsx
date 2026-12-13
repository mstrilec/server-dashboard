import type { McState } from '@sd/shared';
import { useEffect, useState } from 'react';
import { StatusDot } from '../../components/glass/StatusDot';
import { cn } from '../../lib/cn';
import { formatBytes, formatUptime } from '../../lib/format';
import { McActions, type McAction } from './McActions';

/** Fixed by the Minecraft compose file (deploy/minecraft). */
const MC_PORT = 25588;

const STATUS_TEXT: Record<McState['status'], string> = {
  unknown: 'Cannot reach Docker',
  missing: 'Container not created',
  stopped: 'Stopped',
  crashed: 'Crashed',
  starting: 'Starting…',
  running: 'Running',
};

const STATUS_TONE: Record<McState['status'], 'ok' | 'warn' | 'bad' | 'off'> = {
  unknown: 'off',
  missing: 'off',
  stopped: 'off',
  crashed: 'bad',
  starting: 'warn',
  running: 'ok',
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

/** 9.8 GB of 20 GB → "9.8 of 20 GB"; the unit is said once when both share it. */
export function memoryFact(used: number | null, limit: number | null): string {
  if (used === null) return '—';
  const u = formatBytes(used);
  if (limit === null) return u;
  const l = formatBytes(limit);
  const [uNum, uUnit] = u.split(' ');
  const [, lUnit] = l.split(' ');
  return uUnit === lUnit ? `${uNum} of ${l}` : `${u} of ${l}`;
}

function StatusLine({ mc }: { mc: McState }) {
  const now = useNow(mc.status === 'running');
  let text = STATUS_TEXT[mc.status];
  if (mc.status === 'running' && mc.startedAt) {
    text += ` ${formatUptime((now - Date.parse(mc.startedAt)) / 1000)}`;
  }
  return (
    <p className="flex items-center gap-2 text-[15px] whitespace-nowrap">
      <StatusDot tone={STATUS_TONE[mc.status]} />
      <span
        className={cn(
          mc.status === 'running' && 'text-ok',
          mc.status === 'crashed' && 'text-bad',
          mc.status !== 'running' && mc.status !== 'crashed' && 'text-sub',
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
    ['Memory', live ? memoryFact(mc.memoryBytes, mc.memoryLimitBytes) : '—'],
    [
      'Players',
      running ? (mc.max === null ? String(mc.online) : `${mc.online} of ${mc.max}`) : '—',
    ],
    ['Port', String(MC_PORT)],
  ];
  return (
    <dl className="flex flex-wrap gap-x-[22px] gap-y-1 text-[13px] text-sub">
      {facts.map(([k, v]) => (
        <div key={k} className="flex gap-1.5">
          <dt>{k}</dt>
          <dd className="font-semibold text-tx tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const hasFacts = (mc: McState) => mc.status !== 'missing' && mc.status !== 'unknown';

/** State, start/stop/restart and the facts row; on a phone the buttons go full width. */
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
  if (phone) {
    return (
      <div className="flex flex-col gap-3">
        <StatusLine mc={mc} />
        <div className="grid grid-cols-1 gap-2 empty:hidden">
          <McActions
            mc={mc}
            pending={pending}
            onAction={onAction}
            className="h-12! w-full text-sm"
          />
        </div>
        {hasFacts(mc) && <Facts mc={mc} />}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3.5">
        <StatusLine mc={mc} />
        <span className="flex-1" />
        <McActions mc={mc} pending={pending} onAction={onAction} />
      </div>
      {hasFacts(mc) && <Facts mc={mc} />}
    </div>
  );
}
