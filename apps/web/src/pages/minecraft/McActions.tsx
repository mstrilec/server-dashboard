import type { McState } from '@sd/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button, type ButtonProps } from '../../components/ui/button';
import { plural } from '../../lib/format';

export type McAction = 'start' | 'stop' | 'restart';

function stopWhat(online: number): string {
  if (online === 0) return 'Світ збережеться. Запустити знову можна тут або на огляді.';
  return `Зараз у грі ${online} ${plural(online, 'гравець', 'гравці', 'гравців')}. Світ збережеться, їх від'єднає.`;
}

function restartWhat(online: number): string {
  const back = 'Сервер завантажиться знову за кілька хвилин.';
  if (online === 0) return `Світ збережеться. ${back}`;
  return `Зараз у грі ${online} ${plural(online, 'гравець', 'гравці', 'гравців')}, їх від'єднає. ${back}`;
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
          <Button size={size} className={className} disabled={busy || mc.status !== 'running'}>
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
          <Button variant="primary" size={size} className={className} disabled={busy}>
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
