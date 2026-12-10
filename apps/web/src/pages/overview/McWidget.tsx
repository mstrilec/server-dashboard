import type { McState } from '@sd/shared';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { StatusDot } from '../../components/glass/StatusDot';
import { Window } from '../../components/glass/Window';
import { Button } from '../../components/ui/button';
import { formatUptime } from '../../lib/format';
import { useNow } from '../../lib/time';
import { restartWhat, stopWhat } from '../minecraft/McHeader';
import { useMcAction } from '../minecraft/useMcAction';

const STATUS_TEXT: Record<McState['status'], string> = {
  unknown: "немає зв'язку з docker",
  missing: 'контейнер не створено',
  stopped: 'зупинений',
  crashed: 'впав',
  starting: 'запускається…',
  running: 'працює',
};

const STATUS_TONE: Record<McState['status'], 'ok' | 'warn' | 'bad' | 'off'> = {
  unknown: 'off',
  missing: 'off',
  stopped: 'off',
  crashed: 'bad',
  starting: 'warn',
  running: 'ok',
};

const AVATAR_TONES = ['ac', 'ok', 'warn', 'info', 'c2'] as const;

/** The same nick always gets the same colour. */
export function avatarTone(nick: string): (typeof AVATAR_TONES)[number] {
  let h = 0;
  for (const ch of nick) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length]!;
}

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
        {mc.max === null ? mc.online : `${mc.online} з ${mc.max}`}
      </span>
    </div>
  );
}

function Actions({ mc }: { mc: McState }) {
  const { pending, act } = useMcAction();
  const busy = pending !== null;

  if (mc.status === 'stopped' || mc.status === 'crashed') {
    return (
      <Button
        variant="primary"
        size="sm"
        disabled={busy}
        onClick={() => void act('start').catch(() => {})}
      >
        Запустити
      </Button>
    );
  }
  if (mc.status !== 'running' && mc.status !== 'starting') return null;

  // Like the Minecraft page: restart waits for RCON, stop is always there.
  return (
    <>
      <ConfirmDialog
        trigger={
          <Button size="sm" disabled={busy || mc.status !== 'running'}>
            Перезапустити
          </Button>
        }
        title="Перезапустити Minecraft?"
        description={restartWhat(mc.online)}
        confirmLabel="Перезапустити"
        tone="danger"
        onConfirm={() => act('restart')}
      />
      <ConfirmDialog
        trigger={
          <Button variant="primary" size="sm" disabled={busy}>
            Зупинити
          </Button>
        }
        title="Зупинити Minecraft?"
        description={stopWhat(mc.online)}
        confirmLabel="Зупинити"
        tone="danger"
        onConfirm={() => act('stop')}
      />
    </>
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
        <div className="flex flex-col">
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
            <Actions mc={mc} />
          </div>
        </div>
      )}
    </Window>
  );
}
