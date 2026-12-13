import type { McState } from '@sd/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button, type ButtonProps } from '../../components/ui/button';

export type McAction = 'start' | 'stop' | 'restart';

const players = (n: number) => `${n} ${n === 1 ? 'player is' : 'players are'}`;

function stopWhat(online: number): string {
  if (online === 0)
    return 'The world will be saved. You can start it again here or on the overview.';
  return `${players(online)} in game right now. The world will be saved and they will be disconnected.`;
}

function restartWhat(online: number): string {
  const back = 'The server will be back in a few minutes.';
  if (online === 0) return `The world will be saved. ${back}`;
  return `${players(online)} in game right now and will be disconnected. ${back}`;
}

/**
 * Start for a stopped or crashed server; restart and stop (each confirmed) while it runs
 * or starts; nothing otherwise. Used by the Minecraft page and the overview widget.
 */
export function McActions({
  mc,
  pending,
  onAction,
  size,
  className,
}: {
  mc: McState;
  pending: McAction | null;
  onAction: (action: McAction) => Promise<void>;
  size?: ButtonProps['size'];
  className?: string;
}) {
  const busy = pending !== null;

  if (mc.status === 'stopped' || mc.status === 'crashed') {
    return (
      <Button
        variant="primary"
        size={size}
        className={className}
        disabled={busy}
        onClick={() => void onAction('start').catch(() => {})}
      >
        Start
      </Button>
    );
  }
  if (mc.status !== 'running' && mc.status !== 'starting') return null;

  // Starting: RCON is not up yet, so a restart waits for it. Stop stays available: a
  // broken RCON or a hung boot would otherwise leave the server stuck in "Starting…".
  return (
    <>
      <ConfirmDialog
        trigger={
          <Button size={size} className={className} disabled={busy || mc.status !== 'running'}>
            Restart
          </Button>
        }
        title="Restart Minecraft?"
        description={restartWhat(mc.online)}
        confirmLabel="Restart"
        tone="danger"
        onConfirm={() => onAction('restart')}
      />
      <ConfirmDialog
        trigger={
          <Button variant="primary" size={size} className={className} disabled={busy}>
            Stop
          </Button>
        }
        title="Stop Minecraft?"
        description={stopWhat(mc.online)}
        confirmLabel="Stop"
        tone="danger"
        onConfirm={() => onAction('stop')}
      />
    </>
  );
}
