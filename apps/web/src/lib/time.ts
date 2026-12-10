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

const WEEKDAYS = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'] as const;
const MONTHS = [
  'січ',
  'лют',
  'бер',
  'кві',
  'тра',
  'чер',
  'лип',
  'сер',
  'вер',
  'жов',
  'лис',
  'гру',
] as const;

/** 'чт, 10 гру  17:25' */
export function formatBarClock(at: number, tz: string): string {
  const p = zonedParts(at, tz);
  const hh = String(p.hour).padStart(2, '0');
  const mm = String(p.minute).padStart(2, '0');
  return `${WEEKDAYS[p.weekday]}, ${p.day} ${MONTHS[p.month - 1]}  ${hh}:${mm}`;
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
