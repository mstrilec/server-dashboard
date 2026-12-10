import { describe, expect, it } from 'vitest';
import { SPRITE_BLINK, SPRITE_PALETTE, SPRITES } from '../src/components/glass/sprites';
import { nextMood } from '../src/lib/mood';

const tz = 'Europe/Kyiv';
const NOON = Date.UTC(2026, 11, 10, 12);
const NIGHT = Date.UTC(2026, 11, 10, 23, 30); // 01:30 Kyiv

describe('nextMood', () => {
  it('starts sweating at 70% cpu or 80°C', () => {
    expect(nextMood('calm', { cpuAvg30s: 72, tempC: 40, at: NOON, tz })).toBe('sweat');
    expect(nextMood('calm', { cpuAvg30s: 70, tempC: 40, at: NOON, tz })).toBe('sweat');
    expect(nextMood('calm', { cpuAvg30s: 69, tempC: 40, at: NOON, tz })).toBe('calm');
    expect(nextMood('calm', { cpuAvg30s: 10, tempC: 80, at: NOON, tz })).toBe('sweat');
  });

  it('keeps sweating until cpu drops under 60%', () => {
    expect(nextMood('sweat', { cpuAvg30s: 65, tempC: 40, at: NOON, tz })).toBe('sweat');
    expect(nextMood('sweat', { cpuAvg30s: 60, tempC: 40, at: NOON, tz })).toBe('sweat');
    expect(nextMood('sweat', { cpuAvg30s: 59, tempC: 40, at: NOON, tz })).toBe('calm');
  });

  it('keeps sweating while the temperature is still 80°C or more', () => {
    expect(nextMood('sweat', { cpuAvg30s: 20, tempC: 80, at: NOON, tz })).toBe('sweat');
    expect(nextMood('sweat', { cpuAvg30s: 20, tempC: 79, at: NOON, tz })).toBe('calm');
    expect(nextMood('sweat', { cpuAvg30s: 20, tempC: null, at: NOON, tz })).toBe('calm');
  });

  it('sleeps from 00:00 to 07:00 local time when cpu is under 50%', () => {
    expect(nextMood('calm', { cpuAvg30s: 10, tempC: 35, at: NIGHT, tz })).toBe('sleep');
    expect(
      nextMood('calm', { cpuAvg30s: 10, tempC: 35, at: Date.UTC(2026, 11, 10, 5, 0), tz }),
    ).toBe('calm');
    expect(nextMood('calm', { cpuAvg30s: 50, tempC: 35, at: NIGHT, tz })).toBe('calm');
    expect(nextMood('sleep', { cpuAvg30s: 10, tempC: null, at: NOON, tz })).toBe('calm');
  });

  it('sleeps in the night the clocks go forward (03:xx does not exist)', () => {
    expect(
      nextMood('calm', { cpuAvg30s: 10, tempC: 35, at: Date.UTC(2026, 2, 29, 1, 30), tz }),
    ).toBe('sleep');
  });

  it('overheating beats sleep', () => {
    expect(nextMood('calm', { cpuAvg30s: 10, tempC: 85, at: NIGHT, tz })).toBe('sweat');
    expect(nextMood('sleep', { cpuAvg30s: 72, tempC: 40, at: NIGHT, tz })).toBe('sweat');
  });
});

describe('sprites', () => {
  const allowed = new Set(['.', ...Object.keys(SPRITE_PALETTE)]);
  const frames = { ...SPRITES, blink: SPRITE_BLINK };

  it.each(Object.entries(frames))('%s is 16 rows of 16 palette characters', (_name, rows) => {
    expect(rows).toHaveLength(16);
    for (const row of rows) {
      expect(row).toHaveLength(16);
      for (const ch of row) expect(allowed.has(ch)).toBe(true);
    }
  });

  it('blink differs from calm only in the eye rows', () => {
    const diff = SPRITE_BLINK.map((r, i) => (r === SPRITES.calm[i] ? -1 : i)).filter((i) => i >= 0);
    expect(diff).toEqual([5, 6]);
  });
});
