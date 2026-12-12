import { describe, expect, it } from 'vitest';
import { dayKey, zonedParts, zonedToUtc } from '../src/index.js';

const KYIV = 'Europe/Kyiv';

describe('zonedParts', () => {
  it('reads Kyiv wall-clock fields', () => {
    expect(zonedParts(Date.UTC(2026, 11, 10, 15, 25), KYIV)).toEqual({
      year: 2026,
      month: 12,
      day: 10,
      hour: 17,
      minute: 25,
      second: 0,
      weekday: 4,
    });
  });

  it('uses hour 0, not 24, at local midnight', () => {
    expect(zonedParts(Date.UTC(2026, 11, 9, 22, 0), KYIV).hour).toBe(0);
  });
});

describe('zonedToUtc', () => {
  it('converts an ordinary local time', () => {
    expect(zonedToUtc(2026, 12, 10, 17, 25, KYIV)).toBe(Date.UTC(2026, 11, 10, 15, 25));
  });

  it('moves a non-existent local time one hour forward', () => {
    expect(zonedToUtc(2026, 3, 29, 3, 30, KYIV)).toBe(Date.UTC(2026, 2, 29, 1, 30));
  });

  it('picks the first of an ambiguous local time', () => {
    expect(zonedToUtc(2026, 10, 25, 3, 30, KYIV)).toBe(Date.UTC(2026, 9, 25, 0, 30));
  });
});

describe('dayKey', () => {
  it('uses the zone date, not the UTC date', () => {
    expect(dayKey(Date.UTC(2026, 11, 9, 22, 30), KYIV)).toBe('2026-12-10');
  });
});
