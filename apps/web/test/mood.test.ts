import { describe, expect, it } from 'vitest';
import { SPRITE_BLINK, SPRITE_PALETTE, SPRITES } from '../src/components/glass/sprites';
import type { MetricsSnapshot, SmartReport } from '@sd/shared';
import { moodTimeline, nextMood, pulseBpm, vitals, warmthTone } from '../src/lib/mood';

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

function snap(cpu: number, used: number, total: number, temperatureC: number | null = 40) {
  return {
    at: 1,
    cpu: { percent: cpu, model: 'i5', cores: 6 },
    memory: { usedBytes: used, totalBytes: total },
    disk: { usedBytes: 1, totalBytes: 2, availBytes: 1 },
    temperatureC,
    network: { rxBytesPerSec: 0, txBytesPerSec: 0 },
    uptimeSec: 1,
    os: 'Ubuntu',
  } satisfies MetricsSnapshot;
}

function smartReport(over: Partial<Extract<SmartReport, { readable: true }>> = {}): SmartReport {
  return {
    configured: true,
    readable: true,
    stale: false,
    checkedAt: 1,
    model: 'nvme',
    firmware: '1',
    wearPercent: 3,
    powerOnHours: 10,
    temperatureC: 34,
    availableSpare: 100,
    spareThreshold: 10,
    mediaErrors: 0,
    criticalWarning: 0,
    unsafeShutdowns: 0,
    writtenBytes: 1,
    health: 'good',
    ...over,
  };
}

describe('vitals', () => {
  it('derives the four bars', () => {
    expect(vitals(snap(7, 39, 100, 42), smartReport())).toEqual({
      energy: 93,
      fullness: 61,
      health: { value: 97, bad: false },
      warmthC: 42,
    });
  });

  it('flags a SMART state other than good as bad health', () => {
    expect(vitals(snap(7, 39, 100), smartReport({ health: 'warn' })).health.bad).toBe(true);
  });

  it('flags media errors as bad health', () => {
    expect(vitals(snap(7, 39, 100), smartReport({ mediaErrors: 1 })).health.bad).toBe(true);
  });

  it('leaves everything missing as null', () => {
    expect(vitals(snap(7, 39, 100, null), { configured: false }).health).toEqual({
      value: null,
      bad: false,
    });
    expect(vitals(snap(7, 39, 100, null), undefined).warmthC).toBeNull();
    expect(vitals(null, undefined)).toEqual({
      energy: null,
      fullness: null,
      health: { value: null, bad: false },
      warmthC: null,
    });
    expect(vitals(snap(7, 0, 0), undefined).fullness).toBeNull();
  });
});

describe('pulseBpm and warmthTone', () => {
  it('is 50 + cpu, clamped to 50..150', () => {
    expect(pulseBpm(0)).toBe(50);
    expect(pulseBpm(82)).toBe(132);
    expect(pulseBpm(150)).toBe(150);
    expect(pulseBpm(-5)).toBe(50);
    expect(pulseBpm(20.4)).toBe(70);
  });

  it('tones the temperature', () => {
    expect(warmthTone(69)).toBe('ok');
    expect(warmthTone(70)).toBe('warn');
    expect(warmthTone(79)).toBe('warn');
    expect(warmthTone(80)).toBe('bad');
  });
});

describe('moodTimeline', () => {
  const now = Date.UTC(2026, 11, 10, 12, 10); // 14:10 Kyiv
  const point = (at: number, cpu: number, tempC: number | null = 40) => ({
    at,
    cpu,
    memUsedBytes: 1,
    tempC,
    rxBps: 0,
    txBps: 0,
  });

  it('has 48 half-hour buckets ending with the one that holds now', () => {
    const t = moodTimeline([], 'Europe/Kyiv', now);
    expect(t).toHaveLength(48);
    expect(t.every((b) => b.mood === null)).toBe(true);
    expect(t.at(-1)!.start).toBe(Date.UTC(2026, 11, 10, 12, 0));
    expect(t[0]!.start).toBe(Date.UTC(2026, 11, 10, 12, 0) - 47 * 30 * 60_000);
  });

  it('moods each bucket from mean cpu and max temperature', () => {
    const night = Date.UTC(2026, 11, 10, 0, 40); // 02:40 Kyiv, bucket 02:30
    const t = moodTimeline(
      [
        point(night, 5),
        point(night + 60_000, 5),
        point(Date.UTC(2026, 11, 10, 8, 5), 20), // 10:05
        point(Date.UTC(2026, 11, 10, 9, 5), 85), // 11:05
        point(Date.UTC(2026, 11, 10, 10, 5), 10, 82), // 12:05, hot
      ],
      'Europe/Kyiv',
      now,
    );
    const at = (ms: number) => t.find((b) => b.start === ms)!.mood;
    expect(at(Date.UTC(2026, 11, 9, 23, 30) + 60 * 60_000)).toBe('sleep');
    expect(at(Date.UTC(2026, 11, 10, 8, 0))).toBe('calm');
    expect(at(Date.UTC(2026, 11, 10, 9, 0))).toBe('sweat');
    expect(at(Date.UTC(2026, 11, 10, 10, 0))).toBe('sweat');
    expect(at(Date.UTC(2026, 11, 10, 11, 0))).toBeNull();
  });

  it('keeps sweating through a 65% bucket after an 85% one, across empty buckets', () => {
    const base = Date.UTC(2026, 11, 10, 8, 0);
    const t = moodTimeline(
      [point(base, 85), point(base + 30 * 60_000, 65), point(base + 90 * 60_000, 65)],
      'Europe/Kyiv',
      now,
    );
    const at = (ms: number) => t.find((b) => b.start === ms)!.mood;
    expect(at(base)).toBe('sweat');
    expect(at(base + 30 * 60_000)).toBe('sweat');
    expect(at(base + 60 * 60_000)).toBeNull();
    expect(at(base + 90 * 60_000)).toBe('sweat');
  });
});
