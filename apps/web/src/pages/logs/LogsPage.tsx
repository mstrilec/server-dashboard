import type { ContainerSummary } from '@sd/shared';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Console, logDelta, matchesQuery } from '../../components/Console';
import { Window } from '../../components/glass/Window';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { cn } from '../../lib/cn';
import { useChannel, useChannelError, useLogLines } from '../../lib/ws';
import { groupContainers, STANDALONE } from '../containers/groups';

/** Same as the console's scrollback. */
const LOG_LINES = 5000;
/** Container ids are hex; this is also what the logs channel accepts. */
const VALID_ID = /^[A-Za-z0-9_.-]+$/;

const SELECT =
  'h-9 w-full min-w-0 rounded-md border border-line bg-bg2 px-3 text-[13px] text-tx ' +
  'transition-colors duration-150 hover:border-mut touch:h-11 md:w-[260px]';

function ContainerSelect({
  containers,
  value,
  onChange,
}: {
  containers: ContainerSummary[];
  value: string;
  onChange: (id: string) => void;
}) {
  const known = containers.some((c) => c.id === value);
  return (
    <select
      aria-label="Контейнер"
      className={SELECT}
      value={known ? value : ''}
      onChange={(e) => onChange(e.target.value)}
    >
      {!known && (
        <option value="" disabled>
          Обери контейнер
        </option>
      )}
      {groupContainers(containers).map((g) => (
        <optgroup key={g.project ?? ''} label={g.project ?? STANDALONE}>
          {g.containers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.service ?? c.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function Notice({ children, alert }: { children: string; alert?: boolean }) {
  return (
    <div
      role={alert ? 'alert' : undefined}
      className={cn(
        'grid min-h-0 flex-1 place-items-center rounded-md bg-bg2 px-4 py-10 text-center text-[13px]',
        alert ? 'text-bad' : 'text-sub',
      )}
    >
      {children}
    </div>
  );
}

export function LogsPage() {
  const { containerId = null } = useParams();
  const navigate = useNavigate();
  const containers = useChannel<ContainerSummary[]>('containers');
  const listError = useChannelError('containers');
  const [query, setQuery] = useState('');
  // The lines at the moment of «Пауза», for this container only.
  const [pause, setPause] = useState<{ id: string; lines: string[] } | null>(null);

  // Subscribe only to a container the list knows: a stale link would just get an error back.
  const known = containerId !== null && containers?.some((c) => c.id === containerId) === true;
  const activeId = known && VALID_ID.test(containerId) ? containerId : null;
  const notFound = containerId !== null && containers !== undefined && activeId === null;

  const lines = useLogLines(activeId, LOG_LINES);
  const streamError = useChannelError(activeId ? `logs:${activeId}` : null);

  const shown = useMemo(
    () => (query ? lines.filter((l) => matchesQuery(l, query)) : lines),
    [lines, query],
  );

  const paused = pause !== null && pause.id === activeId;
  const missed = useMemo(() => {
    if (!pause || pause.id !== activeId) return 0;
    const { reset, added } = logDelta(pause.lines, lines);
    return reset ? lines.length : added.length;
  }, [pause, activeId, lines]);

  const select = (id: string) => navigate(`/logs/${encodeURIComponent(id)}`);

  let body;
  if (listError) body = <Notice alert>{listError}</Notice>;
  else if (notFound) body = <Notice alert>Контейнер не знайдено</Notice>;
  else if (!activeId) body = <Notice>Обери контейнер, щоб побачити його журнал.</Notice>;
  else if (streamError) body = <Notice alert>{streamError}</Notice>;
  else {
    body = (
      <Console
        label="Журнал"
        lines={shown}
        follow={!paused}
        highlight={query}
        className="h-[60dvh] md:h-auto md:min-h-0 md:flex-1"
      />
    );
  }

  return (
    // From 768 px the window fills the height between the top bar and the dock.
    <div className="flex flex-col px-4 py-4 md:h-[calc(100dvh-144px)] lg:px-6 lg:py-6">
      <h1 className="sr-only">Журнали</h1>
      <Window title="~/журнали" index={1} className="flex min-h-0 min-w-0 flex-col md:flex-1">
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-end md:gap-3.5">
            {containers && (
              <ContainerSelect
                containers={containers}
                value={containerId ?? ''}
                onChange={select}
              />
            )}
            <Input
              aria-label="Пошук у журналі"
              placeholder="Пошук у журналі"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="md:w-[220px]"
            />
            <Button
              disabled={!activeId}
              onClick={() => setPause(paused ? null : { id: activeId!, lines })}
            >
              {paused ? 'Продовжити' : 'Пауза'}
            </Button>
          </div>
          {(query || paused) && (
            <p aria-live="polite" className="flex gap-x-4 text-xs text-sub tabular-nums">
              {query && <span>Збігів: {shown.length}</span>}
              {paused && <span>Нові рядки: {missed}</span>}
            </p>
          )}
          {body}
        </div>
      </Window>
    </div>
  );
}
