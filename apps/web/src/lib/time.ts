import { zonedParts } from '@sd/shared';
import { useEffect, useState } from 'react';

/** Until Task 6 the zone is fixed; later it comes from /api/system. */
export const UI_TZ = 'Europe/Kyiv';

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
