import type { McState, WorldState } from '@sd/shared';
import { Link } from 'react-router';
import { Sky } from '../../components/glass/Sky';
import { StatusDot } from '../../components/glass/StatusDot';
import { Window } from '../../components/glass/Window';
import { formatUptime } from '../../lib/format';
import { useNow } from '../../lib/time';
import { useChannel } from '../../lib/ws';
import { avatarTone } from '../minecraft/avatar';
import { McActions } from '../minecraft/McActions';
import { useMcAction } from '../minecraft/useMcAction';

const STATUS_TEXT: Record<McState['status'], string> = {
  unknown: 'no connection to docker',
  missing: 'container not created',
  stopped: 'stopped',
  crashed: 'crashed',
  starting: 'starting…',
  running: 'running',
};

const STATUS_TONE: Record<McState['status'], 'ok' | 'warn' | 'bad' | 'off'> = {
  unknown: 'off',
  missing: 'off',
  stopped: 'off',
  crashed: 'bad',
  starting: 'warn',
  running: 'ok',
};

function StatusLine({ mc }: { mc: McState }) {
  const now = useNow(30_000);
  let text = STATUS_TEXT[mc.status];
  if (mc.status === 'running' && mc.startedAt) {
    text += ` ${formatUptime((now - Date.parse(mc.startedAt)) / 1000)}`;
  }
  return (
    <p className="flex items-center gap-2 text-[15px]">
      <StatusDot tone={STATUS_TONE[mc.status]} />
      <span>{text}</span>
    </p>
  );
}

function Players({ mc }: { mc: McState }) {
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {mc.players.map((p) => (
        <span
          key={p.name}
          role="img"
          aria-label={p.name}
          title={p.name}
          className="grid size-[26px] place-items-center rounded-[7px] text-[12px] font-bold text-bg"
          style={{ background: `var(--${avatarTone(p.name)})` }}
        >
          {p.name.charAt(0).toUpperCase()}
        </span>
      ))}
      <span className="ml-1.5 text-[12px] text-mut tabular-nums">
        {mc.max === null ? mc.online : `${mc.online} of ${mc.max}`}
      </span>
    </div>
  );
}

/** Server state, TPS, who is online and start / restart / stop. */
export function McWidget({
  mc,
  index,
  className,
}: {
  mc: McState | undefined;
  index?: number;
  className?: string;
}) {
  const { pending, act } = useMcAction();
  const world = useChannel<WorldState>('world');
  const running = mc?.status === 'running';
  return (
    <Window
      title={
        <Link to="/minecraft" className="hover:text-tx">
          minecraft · all the mods
        </Link>
      }
      index={index}
      className={className}
    >
      {mc && (
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <StatusLine mc={mc} />
            {running && (
              <>
                <p className="mt-1 text-[12px] text-mut tabular-nums">
                  TPS {mc.tps === null ? '—' : mc.tps.toFixed(1)}
                </p>
                <Players mc={mc} />
              </>
            )}
            <div className="mt-3 flex gap-2 empty:hidden">
              <McActions mc={mc} pending={pending} onAction={act} size="sm" />
            </div>
          </div>
          {world && <Sky world={world} />}
        </div>
      )}
    </Window>
  );
}
