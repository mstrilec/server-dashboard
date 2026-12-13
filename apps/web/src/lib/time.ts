import { zonedParts } from '@sd/shared';
import { useEffect, useState } from 'react';

/** Until /api/system answers (its `timezone` wins). */
export const UI_TZ = 'Europe/Kyiv';

/** `tz` if Intl knows it, else UI_TZ: a bad TIMEZONE on the server must not crash the shell. */
export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return UI_TZ;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return UI_TZ;
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** 'Thu, 10 Dec 17:25' */
export function formatBarClock(at: number, tz: string): string {
  const p = zonedParts(at, tz);
  const hh = String(p.hour).padStart(2, '0');
  const mm = String(p.minute).padStart(2, '0');
  return `${WEEKDAYS[p.weekday]}, ${p.day} ${MONTHS[p.month - 1]} ${hh}:${mm}`;
}

/** Current epoch ms, refreshed every `intervalMs`. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 'HH:MM' of the instant in `tz`. */
export function formatClock(at: number, tz: string): string {
  const p = zonedParts(at, tz);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** '2026-12-10' → '10 Dec'. */
export function formatDayShort(key: string): string {
  const [, m, d] = key.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1] ?? ''}`.trim();
}

/** 'Thu 10 Dec 17:25' in `tz`. */
export function formatDateTime(at: number, tz: string): string {
  const p = zonedParts(at, tz);
  return `${WEEKDAYS[p.weekday]} ${p.day} ${MONTHS[p.month - 1]} ${pad2(p.hour)}:${pad2(p.minute)}`;
}
