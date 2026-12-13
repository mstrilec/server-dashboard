import type { CommandResult, TeleportRequest } from '@sd/shared';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Window } from '../../components/glass/Window';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Segmented } from '../../components/ui/segmented';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';

type Mode = 'player' | 'coords';

const MODES = [
  { value: 'player', label: 'To a player' },
  { value: 'coords', label: 'To coordinates' },
] as const;

// Same limits as the server (minecraft/commands.ts).
const MAX_XZ = 30_000_000;
const MAX_Y = 2048;
const NUMBER = /^-?(\d+([.,]\d*)?|[.,]\d+)$/;

export const NOT_NUMBERS = 'Enter the coordinates as numbers';
export const OUT_OF_WORLD =
  'Coordinates are outside the world: x and z up to 30 000 000, y from -2048 to 2048';

/** Text fields → coordinates, or the message to show. Accepts «7,5» as well as «7.5». */
export function parseCoords(
  raw: [string, string, string],
): { x: number; y: number; z: number } | { error: string } {
  const values: number[] = [];
  for (const r of raw) {
    const s = r.trim();
    if (!NUMBER.test(s)) return { error: NOT_NUMBERS };
    values.push(Number(s.replace(',', '.')));
  }
  const [x, y, z] = values as [number, number, number];
  if (Math.abs(x) > MAX_XZ || Math.abs(z) > MAX_XZ || Math.abs(y) > MAX_Y) {
    return { error: OUT_OF_WORLD };
  }
  return { x, y, z };
}

function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-line bg-bg2 px-2.5 text-tx touch:h-11',
        'transition-colors duration-150 hover:border-mut disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

const FIELD = 'grid grid-cols-[70px_minmax(0,1fr)] items-center gap-2';

export function TeleportForm({
  players,
  who,
  onWhoChange,
  focusRequest,
  disabled,
  index,
  className,
}: {
  players: string[];
  /** Lifted so a player row's "Teleport" can pick who goes. */
  who: string;
  onWhoChange: (nick: string) => void;
  /** Bumped by a player row: move focus to the destination field. */
  focusRequest: number;
  disabled: boolean;
  index?: number;
  className?: string;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('player');
  const [target, setTarget] = useState('');
  const [coords, setCoords] = useState<[string, string, string]>(['', '', '']);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const destination = useRef<HTMLSelectElement & HTMLInputElement>(null);

  const whoNow = players.includes(who) ? who : (players[0] ?? '');
  const others = players.filter((p) => p !== whoNow);
  const targetNow = others.includes(target) ? target : (others[0] ?? '');

  useEffect(() => {
    if (focusRequest > 0) destination.current?.focus();
  }, [focusRequest]);

  const submit = async () => {
    setError(null);
    let to: TeleportRequest['to'];
    if (mode === 'player') {
      if (!targetNow) return;
      to = { player: targetNow };
    } else {
      const parsed = parseCoords(coords);
      if ('error' in parsed) {
        setError(parsed.error);
        return;
      }
      to = parsed;
    }
    setSending(true);
    try {
      await api<CommandResult>('/api/minecraft/teleport', {
        method: 'POST',
        body: { who: whoNow, to } satisfies TeleportRequest,
      });
      toast(`${whoNow} teleported`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const off = disabled || players.length === 0;
  const canSend = !off && !sending && whoNow !== '' && (mode === 'coords' || targetNow !== '');

  return (
    <Window title="teleport" index={index} className={className}>
      <form
        aria-label="teleport"
        noValidate
        className="flex flex-col gap-2 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className={FIELD}>
          <span>Who</span>
          <Select
            value={whoNow}
            disabled={off}
            onChange={(e) => {
              onWhoChange(e.target.value);
              setError(null);
            }}
          >
            {players.length === 0 && <option value="">Nobody is online</option>}
            {players.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
        </label>
        <Segmented
          aria-label="Where to"
          value={mode}
          onValueChange={(m) => {
            setMode(m);
            setError(null);
          }}
          options={MODES}
        />
        {mode === 'player' ? (
          <label className={FIELD}>
            <span>To whom</span>
            <Select
              ref={destination}
              value={targetNow}
              disabled={off || others.length === 0}
              onChange={(e) => setTarget(e.target.value)}
            >
              {others.length === 0 && <option value="">Nobody else</option>}
              {others.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <fieldset className={FIELD}>
            <legend className="sr-only">Coordinates</legend>
            <span aria-hidden>Where to</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(['x', 'y', 'z'] as const).map((axis, i) => (
                <Input
                  key={axis}
                  ref={i === 0 ? destination : undefined}
                  aria-label={axis}
                  placeholder={axis}
                  value={coords[i]}
                  disabled={off}
                  aria-invalid={error ? true : undefined}
                  autoComplete="off"
                  onChange={(e) => {
                    const next = [...coords] as [string, string, string];
                    next[i] = e.target.value;
                    setCoords(next);
                    setError(null);
                  }}
                  className="px-2"
                />
              ))}
            </div>
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={!canSend} className="mt-1">
          Teleport
        </Button>
      </form>
    </Window>
  );
}
