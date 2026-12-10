import { DOCKER_UNAVAILABLE_MESSAGE, type McState } from '@sd/shared';
import { useState } from 'react';
import { Console } from '../../components/Console';
import { ErrorNotice } from '../../components/ErrorNotice';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import { useIsDesktop, useMediaQuery } from '../../lib/use-media-query';
import { useChannel, useLogLines } from '../../lib/ws';
import { CommandInput } from './CommandInput';
import { McHeader, type McAction } from './McHeader';
import { PlayersList } from './PlayersList';
import { TeleportForm } from './TeleportForm';

/** Same as the console's scrollback. */
const LOG_LINES = 5000;

// Start and restart return before Minecraft has loaded (1–3 min): say it is under way.
const DONE: Record<McAction, string> = {
  start: 'Запускається…',
  stop: 'Зупинено',
  restart: 'Перезапускається…',
};

function NotCreated() {
  return (
    <div className="flex flex-col gap-3 rounded-md bg-console px-3.5 py-3 text-[13px] text-console-text">
      <p>
        Без контейнера панель не може запустити сервер. Створи його один раз на сервері, далі запуск
        і зупинка будуть тут:
      </p>
      <pre className="font-mono text-[12.5px] break-all whitespace-pre-wrap text-lamp">
        cd ~/server-dashboard/deploy/minecraft && docker compose up -d
      </pre>
      <p className="text-console-dim">Зупиняй через панель або docker compose stop, а не down.</p>
    </div>
  );
}

const RCON_HINT: Record<NonNullable<McState['rconProblem']>, string> = {
  auth: 'RCON відхилив пароль. Перевір rcon.password у server.properties і RCON_PASSWORD у deploy/.env та deploy/minecraft/.env',
  slow: 'Сервер стартує вже понад 5 хвилин, а RCON не відповідає. Перевір enable-rcon і rcon.port у server.properties або журнал контейнера',
};

export function MinecraftPage() {
  const desktop = useIsDesktop();
  const wide = useMediaQuery('(min-width: 1024px)');
  const toast = useToast();
  const mc = useChannel<McState>('minecraft');
  const lines = useLogLines(mc?.containerId ?? null, LOG_LINES);
  const [pending, setPending] = useState<McAction | null>(null);
  const [tpWho, setTpWho] = useState('');
  const [focusRequest, setFocusRequest] = useState(0);

  const act = async (action: McAction) => {
    setPending(action);
    try {
      await api(`/api/minecraft/${action}`, { method: 'POST' });
      toast(DONE[action]);
    } catch (err) {
      // Stop and restart run inside a ConfirmDialog, which shows the error itself.
      if (action === 'start') toast(err instanceof Error ? err.message : String(err), 'bad');
      throw err;
    } finally {
      setPending(null);
    }
  };

  const running = mc?.status === 'running';
  const players = mc?.players ?? [];

  const consoleArea = !mc ? (
    <p className="py-2 text-[13px] text-mute">Чекаю на стан сервера…</p>
  ) : mc.status === 'unknown' ? (
    <ErrorNotice>{DOCKER_UNAVAILABLE_MESSAGE}</ErrorNotice>
  ) : mc.status === 'missing' ? (
    <NotCreated />
  ) : (
    <>
      {mc.rconProblem && <ErrorNotice>{RCON_HINT[mc.rconProblem]}</ErrorNotice>}
      <Console
        lines={lines}
        className={wide ? 'flex-1' : desktop ? 'h-[420px]' : 'h-[min(380px,52dvh)]'}
      />
      <CommandInput disabled={!running} />
    </>
  );

  const side = (
    <>
      <PlayersList
        players={players}
        online={mc?.online ?? 0}
        max={mc?.max ?? null}
        disabled={!running}
        onTeleport={(nick) => {
          setTpWho(nick);
          setFocusRequest((n) => n + 1);
        }}
      />
      <TeleportForm
        players={players.map((p) => p.name)}
        who={tpWho}
        onWhoChange={setTpWho}
        focusRequest={focusRequest}
        disabled={!running}
      />
    </>
  );

  const header = mc && <McHeader mc={mc} pending={pending} onAction={act} phone={!desktop} />;

  if (!desktop) {
    return (
      <div className="flex flex-col gap-4 px-4 pt-1 pb-6">
        {header ?? (
          <h1 className="font-display text-[22px] leading-tight font-bold">All the Mods</h1>
        )}
        {consoleArea}
        {side}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[18px] px-[26px] py-5 lg:grid lg:h-[calc(100dvh-56px)] lg:grid-cols-[minmax(0,1fr)_340px]">
      <section
        aria-label="Сервер"
        className="flex min-h-0 min-w-0 flex-col gap-3 rounded-xl bg-raise p-[18px]"
      >
        {header ?? (
          <h1 className="font-display text-[22px] leading-tight font-bold">All the Mods</h1>
        )}
        {consoleArea}
      </section>
      <div className="grid min-h-0 grid-cols-2 items-start gap-3.5 lg:flex lg:flex-col lg:items-stretch lg:overflow-y-auto">
        {side}
      </div>
    </div>
  );
}
