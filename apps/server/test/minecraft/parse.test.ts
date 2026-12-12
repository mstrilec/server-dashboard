import { describe, expect, it } from 'vitest';
import {
  parseDimension,
  parseList,
  parsePos,
  parseTps,
  stripFormatting,
} from '../../src/minecraft/parse.js';

describe('stripFormatting', () => {
  it('removes section-sign codes', () => {
    expect(stripFormatting('§6Hi §fthere§r')).toBe('Hi there');
  });
});

describe('parseList', () => {
  it('parses names', () => {
    expect(parseList('There are 2 of a max of 20 players online: Alex, Steve_01')).toEqual({
      online: 2,
      max: 20,
      names: ['Alex', 'Steve_01'],
    });
  });
  it('parses empty list', () => {
    expect(parseList('There are 0 of a max of 20 players online: ')).toEqual({
      online: 0,
      max: 20,
      names: [],
    });
  });
  it('strips formatting', () => {
    expect(parseList('§6There are 1 of a max of 20 players online: §fSteve_01')).toEqual({
      online: 1,
      max: 20,
      names: ['Steve_01'],
    });
  });
  it('returns null for garbage', () => {
    expect(parseList('Unknown command')).toBeNull();
    expect(parseList('')).toBeNull();
  });
});

describe('parsePos', () => {
  it('floors coordinates', () => {
    expect(parsePos('Alex has the following entity data: [198.5d, 70.0d, -1012.3d]')).toEqual({
      x: 198,
      y: 70,
      z: -1013,
    });
  });
  it('returns null for garbage', () => {
    expect(parsePos('No entity was found')).toBeNull();
  });
});

describe('parseDimension', () => {
  it('extracts the dimension id', () => {
    expect(parseDimension('Alex has the following entity data: "minecraft:the_nether"')).toBe(
      'minecraft:the_nether',
    );
  });
  it('returns null for garbage', () => {
    expect(parseDimension('No entity was found')).toBeNull();
  });
});

describe('parseTps', () => {
  it('parses neoforge overall line, 1 decimal', () => {
    expect(parseTps('Overall: 18.612 TPS (53.728 ms/tick)')).toBe(18.6);
  });
  it('parses mean TPS', () => {
    expect(parseTps('Overall : Mean tick time: 50.0 ms. Mean TPS: 20.000')).toBe(20);
  });
  it('returns null for garbage', () => {
    expect(parseTps('Unknown command')).toBeNull();
  });
});
