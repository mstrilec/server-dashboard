import { DOCKER_UNAVAILABLE_MESSAGE, type McState, type WorldState } from '@sd/shared';
import { useState } from 'react';
import { Console } from '../../components/Console';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Sky } from '../../components/glass/Sky';
import { Window } from '../../components/glass/Window';
import { cn } from '../../lib/cn';
import { worldLabel } from '../../lib/world';
import { useIsDesktop, useMediaQuery } from '../../lib/use-media-query';
import { useChannel, useLogLines } from '../../lib/ws';
import { CommandInput } from './CommandInput';
import { McHeader } from './McHeader';
import { McTabs } from './McTabs';
import { PlayersList } from './PlayersList';
import { ScheduleWindow } from './ScheduleWindow';
import { TeleportForm } from './TeleportForm';
import { useMcAction } from './useMcAction';

/** Same as the console's scrollback. */
const LOG_LINES = 5000;

function NotCreated() {
  return (
    <div className="flex flex-col gap-3 rounded-md bg-bg2 px-3.5 py-3 text-[13px] text-sub">
      <p>
        Without the container the panel cannot start the server. Create it once on the server, then
        start and stop will be here:
      </p>
      <pre className="font-mono text-[12.5px] break-all whitespace-pre-wrap text-ac">
        cd ~/server-dashboard/deploy/minecraft && docker compose up -d
      </pre>
      <p className="text-mut">Stop it from the panel or with docker compose stop, not down.</p>
    </div>
  );
}

const RCON_HINT: Record<NonNullable<McState['rconProblem']>, string> = {
  auth: 'RCON rejected the password. Check rcon.password in server.properties and RCON_PASSWORD in deploy/.env and deploy/minecraft/.env',
  slow: 'The server has been starting for over 5 minutes and RCON is not responding. Check enable-rcon and rcon.port in server.properties, or the container log',
};

/**
 * From 1024 px a 12-column grid:
 *   row 1     state (1–8)           | players (9–12, rows 1–2)
 *   rows 2–4  console (1–8)         | world (9–12, row 3), teleport (row 4)
 * The world window sits in the right column under players; the restart-schedule window
 * takes row 5 below the teleport form.
 * Narrower, one column in DOM order: state, players, world, console, teleport, schedule.
 */
export function MinecraftPage() {
  const desktop = useIsDesktop();
  const wide = useMediaQuery('(min-width: 1024px)');
  const mc = useChannel<McState>('minecraft');
  const world = useChannel<WorldState>('world');
  const lines = useLogLines(mc?.containerId ?? null, LOG_LINES);
  const { pending, act } = useMcAction();
  const [tpWho, setTpWho] = useState('');
  const [focusRequest, setFocusRequest] = useState(0);

  const running = mc?.status === 'running';
  const players = mc?.players ?? [];
  const consoleHeight = wide ? 'h-[460px]' : desktop ? 'h-[420px]' : 'h-[min(380px,52dvh)]';

  const consoleArea = !mc ? (
    // Same size as the console, so the page does not jump when the state arrives.
    <div className={cn('rounded-md bg-bg2', consoleHeight)} />
  ) : mc.status === 'unknown' ? (
    <ErrorNotice>{DOCKER_UNAVAILABLE_MESSAGE}</ErrorNotice>
  ) : mc.status === 'missing' ? (
    <NotCreated />
  ) : (
    <>
      {mc.rconProblem && <ErrorNotice>{RCON_HINT[mc.rconProblem]}</ErrorNotice>}
      <Console lines={lines} className={consoleHeight} />
      <CommandInput disabled={!running} />
    </>
  );

  return (
    <>
      <McTabs />
      <div className="flex flex-col gap-4 px-4 py-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-[22px] lg:px-6 lg:py-6">
        <h1 className="sr-only">Minecraft</h1>
        <Window title="all the mods 10" index={1} className="lg:col-span-8 lg:row-start-1">
          {mc ? (
            <McHeader mc={mc} pending={pending} onAction={act} phone={!desktop} />
          ) : (
            <p className="text-[13px] text-sub">Waiting for the server state…</p>
          )}
        </Window>
        <PlayersList
          players={players}
          online={mc?.online ?? 0}
          max={mc?.max ?? null}
          disabled={!running}
          onTeleport={(nick) => {
            setTpWho(nick);
            setFocusRequest((n) => n + 1);
          }}
          index={2}
          className="lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1"
        />
        {world && (
          <Window title="world" index={3} className="lg:col-span-4 lg:col-start-9 lg:row-start-3">
            <div className="flex items-center gap-3">
              <Sky world={world} />
              <p className="text-[13px] text-sub">{worldLabel(world)}</p>
            </div>
          </Window>
        )}
        <Window title="console" index={4} className="lg:col-span-8 lg:row-span-3 lg:row-start-2">
          <div className="flex flex-col gap-3">{consoleArea}</div>
        </Window>
        <TeleportForm
          players={players.map((p) => p.name)}
          who={tpWho}
          onWhoChange={setTpWho}
          focusRequest={focusRequest}
          disabled={!running}
          index={5}
          className="lg:col-span-4 lg:col-start-9 lg:row-start-4"
        />
        <ScheduleWindow index={6} className="lg:col-span-4 lg:col-start-9 lg:row-start-5" />
      </div>
    </>
  );
}
