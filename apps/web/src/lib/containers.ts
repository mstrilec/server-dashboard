import type { ContainerSeries, ContainerSummary } from '@sd/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** Running → ok, crashed (dead or non-zero exit) → bad, anything else → off. */
export function containerTone(c: ContainerSummary): 'ok' | 'bad' | 'off' {
  if (c.state === 'running') return 'ok';
  if (c.state === 'dead' || (c.state === 'exited' && c.exitCode !== 0)) return 'bad';
  return 'off';
}

/** 24 h of cpu / memory / network per container key; sparklines are optional, so failure is silent. */
export function useContainerHistory() {
  return useQuery({
    queryKey: ['containers', 'history'],
    queryFn: () => api<ContainerSeries[]>('/api/containers/history'),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

/** Non-null values of one series field; fewer than two points cannot make a line. */
export function seriesValues(
  series: ContainerSeries | undefined,
  field: 'cpu' | 'memBytes',
): number[] {
  const values = (series?.points ?? []).map((p) => p[field]).filter((v): v is number => v !== null);
  return values.length >= 2 ? values : [];
}

export const formatPercent = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)}%`);

/** Running containers, biggest CPU first, then biggest memory; unknown values last. */
export function byLoad(list: ContainerSummary[]): ContainerSummary[] {
  return [...list].sort(
    (a, b) =>
      (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1) || (b.memoryBytes ?? -1) - (a.memoryBytes ?? -1),
  );
}
