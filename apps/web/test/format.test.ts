import { describe, expect, it } from 'vitest';
import { formatBytes, formatDimension, formatUptime } from '../src/lib/format';

describe('formatBytes', () => {
  it('uses one decimal below 10 and whole numbers above', () => {
    expect(formatBytes(2.4 * 1024 ** 3)).toBe('2.4 GB');
    expect(formatBytes(31 * 1024 ** 3)).toBe('31 GB');
    expect(formatBytes(180 * 1024 ** 2)).toBe('180 MB');
    expect(formatBytes(2 * 1024 ** 3)).toBe('2 GB');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(0)).toBe('0 B');
  });
  it('returns «—» for garbage', () => {
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(-1)).toBe('—');
  });
});

describe('formatUptime', () => {
  it('shows the two largest units', () => {
    expect(formatUptime(3600 + 25 * 60)).toBe('1 год 25 хв');
    expect(formatUptime(3 * 86400 + 4 * 3600 + 59)).toBe('3 дн 4 год');
    expect(formatUptime(2 * 3600)).toBe('2 год');
    expect(formatUptime(5 * 60 + 10)).toBe('5 хв');
    expect(formatUptime(30)).toBe('менше хвилини');
  });
});

describe('formatDimension', () => {
  it('names vanilla dimensions and strips the namespace from others', () => {
    expect(formatDimension('minecraft:overworld')).toBe('Overworld');
    expect(formatDimension('minecraft:the_nether')).toBe('Nether');
    expect(formatDimension('minecraft:the_end')).toBe('End');
    expect(formatDimension('the_end')).toBe('End');
    expect(formatDimension('twilightforest:twilight_forest')).toBe('twilight_forest');
  });
});
