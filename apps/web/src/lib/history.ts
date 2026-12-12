import {
  dayKey,
  RestartOutcomeSchema,
  zonedToUtc,
  type ActivityDay,
  type ChatMessage,
  type HistoryCursor,
  type HistoryEvent,
  type HistoryRange,
  type PlayerDetail,
  type PlayerTotal,
  type RestartOutcome,
  type TpsPoint,
} from '@sd/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from './api';
import { formatDuration } from './format';

/** Events and chat come in pages of this size; a shorter page is the last one. */
export const PAGE_SIZE = 50;
const DAY_MS = 24 * 3600_000;

// ---------- queries ----------

export function usePlayerTotals(range: HistoryRange) {
  return useQuery({
    queryKey: ['history', 'players', range],
    queryFn: () => api<PlayerTotal[]>(`/api/history/players?range=${range}`),
    refetchInterval: 5 * 60_000,
  });
}

export function useActivity() {
  return useQuery({
    queryKey: ['history', 'activity'],
    queryFn: () => api<ActivityDay[]>('/api/history/activity'),
    refetchInterval: 5 * 60_000,
  });
}

/** One Overworld TPS sample a minute. */
export function useTps() {
  return useQuery({
    queryKey: ['history', 'tps'],
    queryFn: () => api<TpsPoint[]>('/api/history/tps?hours=24'),
    refetchInterval: 60_000,
  });
}

/** Lag events of the last 24 hours, for the TPS chart. */
export function useRecentLags() {
  return useQuery({
    queryKey: ['history', 'lags'],
    queryFn: () =>
      api<HistoryEvent[]>(`/api/history/events?kind=lag&since=${Date.now() - DAY_MS}&limit=200`),
    refetchInterval: 60_000,
  });
}

/** [start, end) of a Kyiv-style day key in `tz`, epoch ms. */
export function dayRange(day: string, tz: string): { start: number; end: number } {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return {
    start: zonedToUtc(y, m, d, 0, 0, tz),
    end: zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, tz),
  };
}

/** The cursor after a full page: its last (oldest) row, by time and id (rows can share a ms). */
export function nextBefore<T extends { at: number; id: number }>(
  page: T[],
): HistoryCursor | undefined {
  const last = page[page.length - 1];
  return page.length < PAGE_SIZE || !last ? undefined : { before: last.at, beforeId: last.id };
}

function setCursor(params: URLSearchParams, c: HistoryCursor | undefined): void {
  if (c?.before !== undefined) params.set('before', String(c.before));
  if (c?.beforeId !== undefined) params.set('beforeId', String(c.beforeId));
}

/** Newest first; `day` narrows the feed to that day; «ще» goes on from the oldest event shown. */
export function useEventFeed(day: string | null, tz: string) {
  return useInfiniteQuery({
    queryKey: ['history', 'events', day, tz],
    initialPageParam: undefined as HistoryCursor | undefined,
    queryFn: ({ pageParam }) => {
      const range = day ? dayRange(day, tz) : null;
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      setCursor(params, pageParam ?? (range ? { before: range.end } : undefined));
      if (range) params.set('since', String(range.start));
      return api<HistoryEvent[]>(`/api/history/events?${params}`);
    },
    getNextPageParam: nextBefore,
    refetchInterval: 60_000,
  });
}

export interface ChatFilter {
  q: string;
  player: string | null;
  day: string | null;
}

export function useChat({ q, player, day }: ChatFilter) {
  return useInfiniteQuery({
    queryKey: ['history', 'chat', q, player, day],
    initialPageParam: undefined as HistoryCursor | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (q) params.set('q', q);
      if (player) params.set('player', player);
      if (day) params.set('day', day);
      setCursor(params, pageParam);
      return api<ChatMessage[]>(`/api/history/chat?${params}`);
    },
    getNextPageParam: nextBefore,
    refetchInterval: 60_000,
  });
}

export function usePlayerDetail(nick: string | null) {
  return useQuery({
    queryKey: ['history', 'player', nick],
    queryFn: () => api<PlayerDetail>(`/api/history/players/${encodeURIComponent(nick!)}`),
    enabled: nick !== null,
  });
}

// ---------- event text ----------

/** `behindMs` of a lag event, or null if the text is not a number. */
export function lagMs(e: HistoryEvent): number | null {
  const ms = Number(e.text);
  return e.text !== null && e.text.trim() !== '' && Number.isFinite(ms) ? ms : null;
}

const lagText = (ms: number | null) =>
  ms === null ? 'лаг' : `лаг ${Math.max(1, Math.round(ms / 1000))} с`;

const RESTART_LABEL: Record<Exclude<RestartOutcome, 'ok'>, string> = {
  cancelled_save: 'скасовано: світ не зберігся',
  skipped_stopped: 'пропущено: сервер вимкнений',
  cancelled_manual: 'скасовано вручну',
  failed_timeout: 'не піднявся за 15 хв',
};

const RESTART_BASE = 'нічний перезапуск';

/** The one text of a nightly restart result, for history events and the schedule window. */
export function restartLabel(outcome: RestartOutcome, durationSec: number | null): string {
  if (outcome !== 'ok') return `${RESTART_BASE}: ${RESTART_LABEL[outcome]}`;
  if (durationSec === null || !Number.isFinite(durationSec)) return `${RESTART_BASE}: готово`;
  const sec = Math.max(0, Math.floor(durationSec));
  return `${RESTART_BASE}: готово за ${sec < 60 ? `${sec} с` : formatDuration(sec)}`;
}

/** `${outcome}` [+ ` ${durationSec}`] → Ukrainian; an unknown outcome → a neutral label. */
function restartText(text: string | null): string {
  const [outcome, duration] = (text ?? '').trim().split(/\s+/);
  if (!outcome || !RestartOutcomeSchema.safeParse(outcome).success) return RESTART_BASE;
  const sec = duration !== undefined && /^\d+(\.\d+)?$/.test(duration) ? Number(duration) : null;
  return restartLabel(outcome as RestartOutcome, sec);
}

/**
 * The event as «who» + «what»: the nick is shown (and clickable) separately.
 * join/leave/advancement have a player; the rest are about the server.
 */
export function eventParts(e: HistoryEvent): { player: string | null; text: string } {
  switch (e.kind) {
    case 'join':
      return { player: e.player, text: 'зайшов у гру' };
    case 'leave':
      return { player: e.player, text: 'вийшов' };
    case 'advancement':
      return { player: e.player, text: `— [${e.text ?? ''}]` };
    case 'lag':
      return { player: null, text: lagText(lagMs(e)) };
    case 'server_start':
      return { player: null, text: 'сервер запущено' };
    case 'server_stop':
      return { player: null, text: 'сервер зупинено' };
    case 'restart':
      return { player: null, text: restartText(e.text) };
    default:
      return { player: null, text: String(e.kind) };
  }
}

export function eventText(e: HistoryEvent): string {
  const { player, text } = eventParts(e);
  return player ? `${player} ${text}` : text;
}

/** The `n` lags with the largest delay, biggest first. */
export function worstLags(lags: HistoryEvent[], n = 3): HistoryEvent[] {
  return lags
    .filter((e) => lagMs(e) !== null)
    .sort((a, b) => lagMs(b)! - lagMs(a)!)
    .slice(0, n);
}

/** Consecutive items of the same day in `tz` (input newest first, order kept). */
export function groupByDay<T extends { at: number }>(
  items: T[],
  tz: string,
): Array<{ day: string; items: T[] }> {
  const groups: Array<{ day: string; items: T[] }> = [];
  for (const item of items) {
    const day = dayKey(item.at, tz);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return groups;
}

// ---------- activity grid ----------

/** 0 for no play, else ceil(4·seconds/max) clamped to 1–4. */
export function activityLevel(seconds: number, max: number): number {
  if (seconds <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((4 * seconds) / max)));
}

const keyOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Weeks (Monday → Sunday) from the Monday on or before the first day to the week of the
 * last one; days before the first and after the last are null. Missing days count as 0.
 */
export function activityWeeks(days: ActivityDay[]): Array<Array<ActivityDay | null>> {
  if (days.length === 0) return [];
  const seconds = new Map(days.map((d) => [d.day, d.seconds]));
  const sorted = [...seconds.keys()].sort();
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const [y, m, d] = first.split('-').map(Number) as [number, number, number];
  const cursor = new Date(Date.UTC(y, m - 1, d));
  cursor.setUTCDate(cursor.getUTCDate() - ((cursor.getUTCDay() + 6) % 7));

  const weeks: Array<Array<ActivityDay | null>> = [];
  while (keyOf(cursor) <= last) {
    const week: Array<ActivityDay | null> = [];
    for (let i = 0; i < 7; i++) {
      const key = keyOf(cursor);
      week.push(key < first || key > last ? null : { day: key, seconds: seconds.get(key) ?? 0 });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}
