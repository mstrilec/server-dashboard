import { useEffect, useState } from 'react';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Window } from '../../components/glass/Window';
import { Input } from '../../components/ui/input';
import { cn } from '../../lib/cn';
import { restartLabel } from '../../lib/history';
import { formatIn, useSaveSchedule, useSchedule } from '../../lib/schedule';
import { formatDateTime, UI_TZ, useNow } from '../../lib/time';

const PHASE_TEXT = {
  countdown: 'попереджаю гравців…',
  saving: 'зберігаю світ…',
  restarting: 'перезапускаю…',
  waiting: 'чекаю, поки підніметься…',
} as const;

const COMPLETE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Nightly restart: on / off, the time (Kyiv), what is next and what happened last. */
export function ScheduleWindow({ index, className }: { index?: number; className?: string }) {
  const query = useSchedule();
  const save = useSaveSchedule();
  const now = useNow();
  const state = query.data;
  const saved = state?.settings.time;
  const [draft, setDraft] = useState(saved ?? '');

  useEffect(() => {
    if (saved !== undefined) setDraft(saved);
  }, [saved]);

  const commitTime = (time: string) => {
    if (!state || save.isPending || !COMPLETE_TIME.test(time) || time === state.settings.time)
      return;
    save.mutate({ enabled: state.settings.enabled, time });
  };

  let next: string | null = null;
  if (state) {
    if (!state.settings.enabled) next = 'вимкнено';
    else next = state.nextRunAt === null ? '—' : formatIn(state.nextRunAt - now);
  }

  return (
    <Window title="нічний перезапуск" index={index} className={className}>
      {query.isError ? (
        <ErrorNotice>{query.error.message}</ErrorNotice>
      ) : !state ? (
        <p className="text-[13px] text-sub">Завантажую…</p>
      ) : (
        <div className="flex flex-col gap-3 text-[13px]">
          <div className="flex items-center justify-between gap-3">
            <span id="schedule-switch-label">перезапуск щодня</span>
            <button
              type="button"
              role="switch"
              aria-checked={state.settings.enabled}
              aria-labelledby="schedule-switch-label"
              disabled={save.isPending}
              onClick={() => save.mutate({ ...state.settings, enabled: !state.settings.enabled })}
              className={cn(
                'relative h-6 w-11 shrink-0 rounded-full border border-line transition-colors duration-150 disabled:opacity-50 touch:h-8 touch:w-14',
                state.settings.enabled ? 'bg-ac' : 'bg-bg2',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute top-0.5 left-0.5 size-4.5 rounded-full bg-tx transition-transform duration-150 touch:size-6.5',
                  state.settings.enabled && 'translate-x-5 touch:translate-x-6',
                )}
              />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="time"
              step={60}
              aria-label="час перезапуску"
              aria-invalid={save.isError || undefined}
              aria-describedby={save.isError ? 'schedule-error' : undefined}
              value={draft}
              disabled={save.isPending}
              // Chrome emits valid intermediate values while typing: save on blur / Enter only.
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                if (COMPLETE_TIME.test(draft)) commitTime(draft);
                else setDraft(state.settings.time);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTime(draft);
              }}
              className="w-32"
            />
            <span className="text-mut">за Києвом</span>
          </div>
          {save.isError && (
            <p id="schedule-error" role="alert" className="text-bad">
              {save.error.message}
            </p>
          )}
          <p className="tabular-nums">{`наступний: ${next}`}</p>
          {state.phase !== 'idle' && <p className="text-warn">{PHASE_TEXT[state.phase]}</p>}
          {state.lastResult && (
            <p className="text-sub">
              {`остання подія: ${restartLabel(state.lastResult.outcome, state.lastResult.durationSec)} · ${formatDateTime(state.lastResult.at, UI_TZ)}`}
            </p>
          )}
        </div>
      )}
    </Window>
  );
}
