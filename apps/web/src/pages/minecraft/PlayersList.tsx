import type { CommandResult, Player } from '@sd/shared';
import { useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { formatDimension } from '../../lib/format';

/** Five tones from the palette, softened so they read as names, not as states. */
const AVATAR_TONES = [
  'color-mix(in srgb, var(--moss) 80%, var(--text))',
  'color-mix(in srgb, var(--lamp) 75%, var(--mute))',
  'color-mix(in srgb, var(--red-text) 80%, var(--mute))',
  'var(--console-text)',
  'color-mix(in srgb, var(--moss) 50%, var(--lamp))',
] as const;

/** Same nick → same tone, on every device. */
export function avatarTone(nick: string): string {
  let h = 0;
  for (let i = 0; i < nick.length; i++) h = (h * 31 + nick.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length]!;
}

function where(p: Player): string {
  const dim = p.dimension ? formatDimension(p.dimension) : null;
  const pos = p.pos
    ? [p.pos.x, p.pos.y, p.pos.z].map((v) => String(Math.floor(v))).join(' / ')
    : null;
  if (dim && pos) return `${dim}, ${pos}`;
  return dim ?? pos ?? 'Де саме, поки невідомо';
}

const playerPath = (nick: string, action: 'op' | 'deop' | 'kick') =>
  `/api/minecraft/players/${encodeURIComponent(nick)}/${action}`;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function PlayerActions({
  player,
  disabled,
  onTeleport,
}: {
  player: Player;
  disabled: boolean;
  onTeleport: () => void;
}) {
  const toast = useToast();
  const [opPending, setOpPending] = useState(false);
  const [reason, setReason] = useState('');

  const toggleOp = async () => {
    setOpPending(true);
    try {
      await api<CommandResult>(playerPath(player.name, player.op ? 'deop' : 'op'), {
        method: 'POST',
      });
      toast(player.op ? `${player.name} більше не op` : `${player.name} тепер op`);
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setOpPending(false);
    }
  };

  const kick = async () => {
    const r = reason.trim();
    await api<CommandResult>(playerPath(player.name, 'kick'), {
      method: 'POST',
      body: r ? { reason: r } : {},
    });
    toast(`${player.name} кікнуто`);
  };

  return (
    <div className="col-span-full flex flex-wrap gap-1.5 pt-1">
      <Button size="sm" disabled={disabled} onClick={onTeleport}>
        Телепортувати
      </Button>
      <Button size="sm" disabled={disabled || opPending} onClick={() => void toggleOp()}>
        {player.op ? 'Забрати op' : 'Видати op'}
      </Button>
      <ConfirmDialog
        trigger={
          <Button size="sm" variant="danger" disabled={disabled}>
            Кікнути
          </Button>
        }
        onOpenChange={(open) => {
          if (open) setReason('');
        }}
        title={`Кікнути ${player.name}?`}
        description="Гравця від'єднає від сервера. Зайти знову можна одразу."
        confirmLabel="Кікнути"
        tone="danger"
        onConfirm={kick}
      >
        <label className="flex flex-col gap-1.5 text-[13px]">
          <span className="text-mute">Причина (необов&apos;язково)</span>
          <Input
            value={reason}
            maxLength={100}
            onChange={(e) => setReason(e.target.value)}
            autoComplete="off"
          />
        </label>
      </ConfirmDialog>
    </div>
  );
}

/** Who is online; a row opens its actions. */
export function PlayersList({
  players,
  online,
  max,
  disabled,
  onTeleport,
}: {
  players: Player[];
  online: number;
  max: number | null;
  disabled: boolean;
  onTeleport: (nick: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <section aria-labelledby="mc-players" className="rounded-xl bg-raise p-4">
      <h2 id="mc-players" className="mb-3 flex justify-between text-sm font-semibold">
        Онлайн{' '}
        <span className="font-normal text-mute tabular-nums">
          {max === null ? online : `${online} з ${max}`}
        </span>
      </h2>
      {players.length === 0 ? (
        <p className="px-2 pb-1 text-[13px] text-mute">Нікого немає онлайн</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {players.map((p) => {
            const expanded = open === p.name;
            return (
              <li
                key={p.name}
                className={cn(
                  'grid grid-cols-[30px_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-md p-2',
                  'transition-colors duration-150',
                  expanded ? 'bg-raise-2' : 'hover:bg-raise-2/60',
                )}
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : p.name)}
                  className="col-span-full grid grid-cols-subgrid items-center text-left"
                >
                  <span
                    aria-hidden
                    className="grid size-[30px] place-items-center rounded-sm font-display text-[13px] font-bold text-bg"
                    style={{ background: avatarTone(p.name) }}
                  >
                    {p.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">
                      {p.name}
                      {p.op && (
                        <>
                          {' '}
                          <span className="ml-0.5 text-[11px] font-medium text-lamp">op</span>
                        </>
                      )}
                    </span>
                    <span className="block truncate text-xs text-mute tabular-nums">
                      {where(p)}
                    </span>
                  </span>
                  <span aria-hidden className="text-lg tracking-[1px] text-mute">
                    ···
                  </span>
                </button>
                {expanded && (
                  <PlayerActions
                    player={p}
                    disabled={disabled}
                    onTeleport={() => onTeleport(p.name)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
