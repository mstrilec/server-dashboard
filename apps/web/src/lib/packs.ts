import {
  dayKey,
  type PackAward,
  type PackAwardKind,
  type PackDetail,
  type PacksAll,
  type PacksList,
  type PackSummary,
} from '@sd/shared';
import { useQuery } from '@tanstack/react-query';
import { api, ApiRequestError } from './api';
import { groupThousands } from './smart';
import { formatDayShort } from './time';

const REFETCH_MS = 10 * 60_000;

/** No packs configured on the server: the routes answer 404, the same as `not_configured`. */
async function packsApi<T extends { status: string }>(path: string): Promise<T | NotConfigured> {
  try {
    return await api<T>(path);
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 404) return { status: 'not_configured' };
    throw e;
  }
}
type NotConfigured = { status: 'not_configured' };

export function usePacks() {
  return useQuery({
    queryKey: ['packs'],
    queryFn: () => packsApi<PacksList>('/api/packs'),
    refetchInterval: REFETCH_MS,
  });
}

export function usePacksAll() {
  return useQuery({
    queryKey: ['packs', 'all'],
    queryFn: () => packsApi<PacksAll>('/api/packs/all'),
    refetchInterval: REFETCH_MS,
  });
}

/** One pack; only a pack id from the list is ever requested. */
export function usePack(id: string | null) {
  const list = usePacks().data;
  const known = id !== null && list?.status === 'ok' && list.packs.some((p) => p.id === id);
  return useQuery({
    queryKey: ['packs', 'one', id],
    queryFn: () => api<PackDetail>(`/api/packs/${encodeURIComponent(id!)}`),
    enabled: known,
    refetchInterval: REFETCH_MS,
  });
}

/** Current pack first, then the latest end of period first; packs without a period last. */
export function sortPacks(packs: PackSummary[]): PackSummary[] {
  const end = (p: PackSummary) =>
    p.period === null ? -Infinity : (p.period.end ?? Number.MAX_SAFE_INTEGER);
  return [...packs].sort(
    (a, b) => Number(b.current) - Number(a.current) || end(b) - end(a) || a.id.localeCompare(b.id),
  );
}

const AWARD_TITLE: Record<PackAwardKind, string> = {
  deaths: 'most deaths',
  miner: 'top miner',
  explorer: 'explorer',
  slayer: 'mob slayer',
  trader: 'trader',
  achiever: 'achiever',
};

export const awardTitle = (kind: PackAwardKind): string => AWARD_TITLE[kind];

/** 212.4 → '212 h', 3.5 → '3.5 h', 4120 → '4 120 h'. */
export function formatHours(h: number): string {
  if (h < 10) return `${Number(h.toFixed(1))} h`;
  return `${groupThousands(h)} h`;
}

/** 412000 → '412k blocks', 3912 → '3 912 km'. */
export function awardValue(a: PackAward): string {
  const v = a.value;
  switch (a.kind) {
    case 'deaths':
      return groupThousands(v);
    case 'miner':
      return v >= 10_000 ? `${Math.round(v / 1000)}k blocks` : `${groupThousands(v)} blocks`;
    case 'explorer':
      return `${groupThousands(v)} km`;
    case 'slayer':
      return groupThousands(v);
    case 'trader':
      return `${groupThousands(v)} trades`;
    case 'achiever':
      return `${groupThousands(v)} advancements`;
  }
}

/** '26 Oct 2026' in `tz`. */
export function formatPackDate(at: number, tz: string): string {
  const key = dayKey(at, tz);
  return `${formatDayShort(key)} ${key.slice(0, 4)}`;
}

/** Colours of the timeline bars and chips, in turn. */
export const PACK_COLORS = ['var(--ac)', 'var(--info)', 'var(--c2)', 'var(--warn)', 'var(--ac2)'];
