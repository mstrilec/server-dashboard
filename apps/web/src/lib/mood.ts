import { zonedParts } from '@sd/shared';
import type { MetricsPoint, MetricsSnapshot, SmartReport } from '@sd/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { safeTimeZone } from './time';
import { useSystemInfo } from './system';
import { useChannel } from './ws';

export type Mood = 'calm' | 'sweat' | 'sleep';

export interface MoodInput {
  cpuAvg30s: number;
  tempC: number | null;
  at: number;
  tz: string;
}

const WINDOW_MS = 30_000;

/** Sweat from 70% cpu or 80°C; stay sweating until cpu < 60% and temp < 80°C. Overheating beats sleep. */
export function nextMood(prev: Mood, { cpuAvg30s, tempC, at, tz }: MoodInput): Mood {
  const hot = tempC !== null && tempC >= 80;
  if (prev === 'sweat' ? cpuAvg30s >= 60 || hot : cpuAvg30s >= 70 || hot) return 'sweat';
  const hour = zonedParts(at, tz).hour;
  if (hour >= 0 && hour < 7 && cpuAvg30s < 50) return 'sleep';
  return 'calm';
}

export function moodCaption(mood: Mood, cpuAvg30s: number, tempC: number | null): string {
  if (mood === 'sleep') return 'sleeping';
  if (mood === 'calm') return 'calm';
  return tempC !== null && tempC >= 80
    ? `sweating: ${Math.round(tempC)}°C`
    : `sweating: cpu ${Math.round(cpuAvg30s)}%`;
}

export interface Vitals {
  energy: number | null;
  fullness: number | null;
  health: { value: number | null; bad: boolean };
  warmthC: number | null;
}

const pct = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

/** The four tamagotchi bars; anything not known (yet) is `null`, never NaN. */
export function vitals(
  snapshot: MetricsSnapshot | null | undefined,
  smart: SmartReport | null | undefined,
): Vitals {
  const cpu = snapshot?.cpu?.percent;
  const mem = snapshot?.memory;
  const smartOk = smart && 'readable' in smart && smart.readable ? smart : null;
  const wear = smartOk?.wearPercent;
  const temp = snapshot?.temperatureC;
  return {
    energy: typeof cpu === 'number' && Number.isFinite(cpu) ? pct(100 - cpu) : null,
    fullness:
      mem && mem.totalBytes > 0 && Number.isFinite(mem.usedBytes)
        ? pct(100 - (mem.usedBytes / mem.totalBytes) * 100)
        : null,
    health: {
      value: typeof wear === 'number' && Number.isFinite(wear) ? pct(100 - wear) : null,
      bad: smartOk !== null && (smartOk.mediaErrors > 0 || smartOk.health !== 'good'),
    },
    warmthC: typeof temp === 'number' && Number.isFinite(temp) ? temp : null,
  };
}

/** Heartbeat for the pulse line: 50 + cpu, kept within 50..150. */
export function pulseBpm(cpuAvg30s: number): number {
  return Math.round(Math.min(150, Math.max(50, 50 + cpuAvg30s)));
}

export type Tone = 'ok' | 'warn' | 'bad';

export function warmthTone(c: number): Tone {
  return c >= 80 ? 'bad' : c >= 70 ? 'warn' : 'ok';
}

const BUCKET_MS = 30 * 60_000;
const BUCKETS = 48;

/** 48 half-hour buckets (aligned to :00/:30 in `tz`), the last one holding `now`; no points: `null`. */
export function moodTimeline(
  points: MetricsPoint[],
  tz: string,
  now: number,
): { start: number; mood: Mood | null }[] {
  const p = zonedParts(now, tz);
  const last = now - (p.minute % 30) * 60_000 - p.second * 1000 - (((now % 1000) + 1000) % 1000);
  const first = last - (BUCKETS - 1) * BUCKET_MS;
  const sums = Array.from({ length: BUCKETS }, () => ({
    cpu: 0,
    n: 0,
    temp: null as number | null,
  }));
  for (const pt of points) {
    const b = sums[Math.floor((pt.at - first) / BUCKET_MS)];
    if (!b || pt.at >= last + BUCKET_MS) continue;
    b.cpu += pt.cpu;
    b.n += 1;
    if (pt.tempC !== null && (b.temp === null || pt.tempC > b.temp)) b.temp = pt.tempC;
  }
  // Carry the mood forward in time so the strip has the same hysteresis as the live caption.
  let carried: Mood = 'calm';
  return sums.map((b, i) => {
    const start = first + i * BUCKET_MS;
    if (b.n === 0) return { start, mood: null };
    carried = nextMood(carried, { cpuAvg30s: b.cpu / b.n, tempC: b.temp, at: start, tz });
    return { start, mood: carried };
  });
}

/** Metrics for the last 24 h; shares its cache with the history charts. */
export function useMetricsHistory() {
  return useQuery({
    queryKey: ['metrics-history'],
    queryFn: () => api<MetricsPoint[]>('/api/metrics/history'),
    refetchInterval: 60_000,
  });
}

interface Sample {
  at: number;
  percent: number;
}

/** The server's mood from the `metrics` channel: cpu averaged over the last 30 s. */
export function useMood(): { mood: Mood; caption: string; cpuAvg30s: number | null } {
  const metrics = useChannel<MetricsSnapshot>('metrics');
  const tz = safeTimeZone(useSystemInfo().data?.timezone);
  const samples = useRef<Sample[]>([]);
  const [state, setState] = useState<{ mood: Mood; caption: string; cpuAvg30s: number | null }>({
    mood: 'calm',
    caption: moodCaption('calm', 0, null),
    cpuAvg30s: null,
  });

  useEffect(() => {
    if (!metrics) return;
    const list = samples.current;
    if (list.at(-1)?.at !== metrics.at) list.push({ at: metrics.at, percent: metrics.cpu.percent });
    const fresh = list.filter((s) => s.at > metrics.at - WINDOW_MS);
    samples.current = fresh;
    const cpuAvg30s = fresh.reduce((sum, s) => sum + s.percent, 0) / fresh.length;
    const tempC = metrics.temperatureC;
    setState((prev) => {
      const mood = nextMood(prev.mood, { cpuAvg30s, tempC, at: metrics.at, tz });
      const caption = moodCaption(mood, cpuAvg30s, tempC);
      return mood === prev.mood && caption === prev.caption && cpuAvg30s === prev.cpuAvg30s
        ? prev
        : { mood, caption, cpuAvg30s };
    });
  }, [metrics, tz]);

  return state;
}
