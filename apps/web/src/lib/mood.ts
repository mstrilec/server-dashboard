import { zonedParts } from '@sd/shared';
import type { MetricsSnapshot } from '@sd/shared';
import { useEffect, useRef, useState } from 'react';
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

interface Sample {
  at: number;
  percent: number;
}

/** The server's mood from the `metrics` channel: cpu averaged over the last 30 s. */
export function useMood(): { mood: Mood; caption: string } {
  const metrics = useChannel<MetricsSnapshot>('metrics');
  const tz = safeTimeZone(useSystemInfo().data?.timezone);
  const samples = useRef<Sample[]>([]);
  const [state, setState] = useState<{ mood: Mood; caption: string }>({
    mood: 'calm',
    caption: moodCaption('calm', 0, null),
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
      return mood === prev.mood && caption === prev.caption ? prev : { mood, caption };
    });
  }, [metrics, tz]);

  return state;
}
