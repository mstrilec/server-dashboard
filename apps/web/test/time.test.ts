import { describe, expect, it } from 'vitest';
import { formatBarClock, safeTimeZone, UI_TZ } from '../src/lib/time';

describe('formatBarClock', () => {
  it('formats weekday, day, month and time in the UI zone', () => {
    expect(formatBarClock(Date.UTC(2026, 11, 10, 15, 25), 'Europe/Kyiv')).toBe('Thu, 10 Dec 17:25');
  });

  it('zero-pads the time and uses the zone date', () => {
    expect(formatBarClock(Date.UTC(2026, 6, 4, 21, 5), UI_TZ)).toBe('Sun, 5 Jul 00:05');
  });
});

describe('safeTimeZone', () => {
  it('keeps a valid IANA zone', () => {
    expect(safeTimeZone('Europe/London')).toBe('Europe/London');
    expect(safeTimeZone('UTC')).toBe('UTC');
  });

  it('falls back to the UI zone for a missing or invalid zone', () => {
    expect(safeTimeZone(undefined)).toBe(UI_TZ);
    expect(safeTimeZone('')).toBe(UI_TZ);
    expect(safeTimeZone('Not/AZone')).toBe(UI_TZ);
    expect(() => formatBarClock(0, safeTimeZone('Mars/Olympus'))).not.toThrow();
  });
});
