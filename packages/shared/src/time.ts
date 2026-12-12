export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday. */
  weekday: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(tz, f);
  }
  return f;
}

/** Wall-clock fields of the instant `at` (epoch ms) in the time zone `tz`. */
export function zonedParts(at: number, tz: string): ZonedParts {
  const v: Record<string, number> = {};
  for (const p of formatterFor(tz).formatToParts(at)) {
    if (p.type !== 'literal') v[p.type] = Number(p.value);
  }
  const year = v.year!;
  const month = v.month!;
  const day = v.day!;
  return {
    year,
    month,
    day,
    hour: v.hour! % 24,
    minute: v.minute!,
    second: v.second!,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

function wallAsUtc(p: ZonedParts): number {
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/**
 * The instant at which the wall clock in `tz` reads the given time (month 1–12).
 * A skipped local time maps to one hour later; an ambiguous one to its first occurrence.
 */
export function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  tz: string,
): number {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const DAY = 24 * 3600 * 1000;
  const before = wallAsUtc(zonedParts(wall - DAY, tz)) - (wall - DAY);
  const after = wallAsUtc(zonedParts(wall + DAY, tz)) - (wall + DAY);
  const matches = [...new Set([before, after])]
    .map((offset) => wall - offset)
    .filter((t) => wallAsUtc(zonedParts(t, tz)) === wall);
  if (matches.length > 0) return Math.min(...matches);
  // Skipped by a spring-forward gap: read it with the pre-gap offset (lands one hour later).
  return wall - before;
}

/** 'YYYY-MM-DD' of the instant in `tz`. */
export function dayKey(at: number, tz: string): string {
  const p = zonedParts(at, tz);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
