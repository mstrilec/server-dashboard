import { describe, expect, it } from 'vitest';
import { formatBarClock, UI_TZ } from '../src/lib/time';

describe('formatBarClock', () => {
  it('formats weekday, day, month and time in the UI zone', () => {
    expect(formatBarClock(Date.UTC(2026, 11, 10, 15, 25), 'Europe/Kyiv')).toBe('чт, 10 гру  17:25');
  });

  it('zero-pads the time and uses the zone date', () => {
    expect(formatBarClock(Date.UTC(2026, 6, 4, 21, 5), UI_TZ)).toBe('нд, 5 лип  00:05');
  });
});
