import type { ScheduleSettings, ScheduleState } from '@sd/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

const KEY = ['minecraft', 'schedule'] as const;
const URL = '/api/minecraft/schedule';

/** 30 s normally, 5 s while a restart is running. */
export function useSchedule() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => api<ScheduleState>(URL),
    refetchInterval: (q) => (q.state.data?.phase === 'idle' ? 30_000 : 5_000),
  });
}

/** PUT the settings; the returned state replaces the cached one. */
export function useSaveSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: ScheduleSettings) =>
      api<ScheduleState>(URL, { method: 'PUT', body: settings }),
    onSuccess: (state) => qc.setQueryData(KEY, state),
  });
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** '11:35:12'; hours are not capped, a past moment is '00:00:00'. */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
}

/** 'через 11 год 35 хв'; at least 'через 1 хв' until it is due, then 'зараз'. */
export function formatIn(ms: number): string {
  if (ms <= 0) return 'зараз';
  const min = Math.max(1, Math.floor(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `через ${m} хв`;
  return m > 0 ? `через ${h} год ${m} хв` : `через ${h} год`;
}

/** 'HH:MM' minus `minutes`, wrapping over midnight: ('00:03', 5) → '23:58'. */
export function minusMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const total = (((h * 60 + m - minutes) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}
