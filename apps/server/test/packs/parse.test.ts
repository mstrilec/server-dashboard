import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PackPlayerStats } from '@sd/shared';
import { describe, expect, it } from 'vitest';
import {
  computeAwards,
  countAdvancements,
  detectLoader,
  parsePlayerStats,
  periodFromLogs,
  readNameMaps,
} from '../../src/packs/parse.js';

const fixture = (p: string) =>
  readFileSync(fileURLToPath(new URL(`../fixtures/packs/${p}`, import.meta.url)), 'utf8');

const U1 = '00000000-0000-0000-0000-000000000001';
const U2 = '00000000-0000-0000-0000-000000000002';
const stats = (s: object) => JSON.stringify({ stats: s, DataVersion: 3955 });

describe('parsePlayerStats', () => {
  it('converts play time to hours', () => {
    const p = parsePlayerStats(
      stats({ 'minecraft:custom': { 'minecraft:play_time': 72000 } }),
      U1,
      'Alex',
      5,
    );
    expect(p).toMatchObject({ uuid: U1, name: 'Alex', hours: 1, lastSeen: 5 });
  });

  it('sums mined and crafted values', () => {
    const p = parsePlayerStats(
      stats({
        'minecraft:mined': { 'minecraft:a': 10, 'minecraft:b': 5 },
        'minecraft:crafted': { 'minecraft:c': 2, 'minecraft:d': 'x' },
      }),
      U1,
      'Alex',
      0,
    );
    expect(p.blocksMined).toBe(15);
    expect(p.itemsCrafted).toBe(2);
  });

  it('sums distances in km', () => {
    const p = parsePlayerStats(
      stats({
        'minecraft:custom': {
          'minecraft:walk_one_cm': 150000,
          'minecraft:sprint_one_cm': 50000,
          'minecraft:fly_one_cm': 100000,
          'minecraft:aviate_one_cm': 200000,
          'minecraft:swim_one_cm': 100000,
          'minecraft:walk_on_water_one_cm': 100000,
          'minecraft:boat_one_cm': 100000,
          'minecraft:strider_one_cm': 400000,
        },
      }),
      U1,
      'Alex',
      0,
    );
    expect(p.walkedKm).toBe(2);
    expect(p.flownKm).toBe(3);
    expect(p.swumKm).toBe(2);
    expect(p.ridKm).toBe(5);
  });

  it('reads the other counters', () => {
    const p = parsePlayerStats(
      stats({
        'minecraft:custom': {
          'minecraft:deaths': 3,
          'minecraft:mob_kills': 4,
          'minecraft:jump': 5,
          'minecraft:damage_dealt': 25,
          'minecraft:damage_taken': 10,
          'minecraft:traded_with_villager': 6,
        },
      }),
      U1,
      'Alex',
      0,
    );
    expect(p).toMatchObject({
      deaths: 3,
      mobKills: 4,
      jumps: 5,
      damageDealt: 2.5,
      damageTaken: 1,
      trades: 6,
    });
  });

  it('defaults missing keys to 0 and ignores non-numbers', () => {
    const p = parsePlayerStats(
      stats({ 'minecraft:custom': { 'minecraft:deaths': 'many' } }),
      U1,
      'Alex',
      0,
    );
    expect(p).toMatchObject({ hours: 0, deaths: 0, blocksMined: 0, walkedKm: 0, advancements: 0 });
  });

  it('throws on invalid JSON or a missing stats object', () => {
    expect(() => parsePlayerStats('{', U1, 'Alex', 0)).toThrow();
    expect(() => parsePlayerStats('{"DataVersion":1}', U1, 'Alex', 0)).toThrow();
    expect(() => parsePlayerStats('{"stats":[]}', U1, 'Alex', 0)).toThrow();
  });
});

describe('countAdvancements', () => {
  it('counts done, non-recipe, non-root entries', () => {
    expect(countAdvancements(fixture(`pack-alpha/world/advancements/${U1}.json`))).toBe(2);
  });
  it('ignores a nested root and other namespaces recipes', () => {
    const json = JSON.stringify({
      'a:tab/root': { done: true },
      'b:recipes/x': { done: true },
      'b:x/y': { done: true },
      DataVersion: 1,
    });
    expect(countAdvancements(json)).toBe(1);
  });
});

describe('readNameMaps', () => {
  it('prefers usercache over usernamecache', () => {
    const m = readNameMaps(
      fixture('pack-alpha/usercache.json'),
      JSON.stringify({
        [U1]: 'other',
        [U2]: 'Steve_01',
        '00000000-0000-0000-0000-000000000009': 'Alex',
      }),
    );
    expect(m.get(U1)).toBe('ded_control');
    expect(m.get(U2)).toBe('Steve_01');
    expect(m.get('00000000-0000-0000-0000-000000000009')).toBe('Alex');
  });
  it('reads usernamecache alone', () => {
    expect(
      readNameMaps(null, fixture('pack-beta/usernamecache.json')).get(
        '00000000-0000-0000-0000-000000000003',
      ),
    ).toBe('steve_01');
  });
  it('returns an empty map for nothing or garbage', () => {
    expect(readNameMaps(null, null).size).toBe(0);
    expect(readNameMaps('{', '[').size).toBe(0);
  });
});

describe('detectLoader', () => {
  const none = { neoforge: [], forge: [] };
  it('finds NeoForge from the installer jar', () => {
    expect(detectLoader(['neoforge-21.1.259-installer.jar'], none)).toEqual({
      name: 'NeoForge',
      version: '21.1.259',
    });
  });
  it('finds NeoForge from libraries', () => {
    expect(detectLoader([], { neoforge: ['21.1.100'], forge: [] })).toEqual({
      name: 'NeoForge',
      version: '21.1.100',
    });
  });
  it('finds Fabric from the launcher jar', () => {
    expect(
      detectLoader(['fabric-server-mc.1.21.1-loader.0.19.2-launcher.1.1.1.jar'], none),
    ).toEqual({
      name: 'Fabric',
      version: '0.19.2',
    });
  });
  it('finds Forge from libraries', () => {
    expect(detectLoader([], { neoforge: [], forge: ['1.20.1-47.2.0'] })).toEqual({
      name: 'Forge',
      version: '47.2.0',
    });
  });
  it('returns null otherwise', () => {
    expect(detectLoader(['server.properties'], none)).toBeNull();
  });
});

describe('periodFromLogs', () => {
  it('spans the dated logs in the zone', () => {
    const p = periodFromLogs(
      ['2026-10-26-1.log.gz', '2026-12-12-3.log.gz', 'latest.log', 'debug-1.log.gz'],
      'Europe/Kyiv',
    );
    expect(p).toEqual({
      start: Date.UTC(2026, 9, 25, 22, 0, 0, 0), // EET: DST ended on 25 Oct
      end: Date.UTC(2026, 11, 12, 21, 59, 59, 999),
    });
  });
  it('uses EEST day boundaries in summer', () => {
    // 21 Jun is UTC+3: local midnight is 21:00 UTC the day before.
    expect(periodFromLogs(['2026-06-20-1.log.gz'], 'Europe/Kyiv')).toEqual({
      start: Date.UTC(2026, 5, 19, 21, 0, 0, 0),
      end: Date.UTC(2026, 5, 20, 20, 59, 59, 999),
    });
  });
  it('handles the spring change (EET to EEST on 28 Mar 2027)', () => {
    // 27 Mar is still UTC+2, so the day after ends at 22:00 UTC; 28 Mar 00:00 EET = 27 Mar 22:00 UTC.
    expect(periodFromLogs(['2027-03-27-1.log.gz'], 'Europe/Kyiv')).toEqual({
      start: Date.UTC(2027, 2, 26, 22, 0, 0, 0),
      end: Date.UTC(2027, 2, 27, 21, 59, 59, 999),
    });
    // 28 Mar is a 23 hour day: 00:00 EET to 29 Mar 00:00 EEST (28 Mar 21:00 UTC).
    expect(periodFromLogs(['2027-03-28-1.log.gz'], 'Europe/Kyiv')).toEqual({
      start: Date.UTC(2027, 2, 27, 22, 0, 0, 0),
      end: Date.UTC(2027, 2, 28, 20, 59, 59, 999),
    });
  });
  it('handles the autumn change (EEST to EET on 31 Oct 2027)', () => {
    // 31 Oct is a 25 hour day: 00:00 EEST (30 Oct 21:00 UTC) to 1 Nov 00:00 EET (31 Oct 22:00 UTC).
    expect(periodFromLogs(['2027-10-31-1.log.gz'], 'Europe/Kyiv')).toEqual({
      start: Date.UTC(2027, 9, 30, 21, 0, 0, 0),
      end: Date.UTC(2027, 9, 31, 21, 59, 59, 999),
    });
  });
  it('returns null without dated logs', () => {
    expect(periodFromLogs(['latest.log', 'debug-1.log.gz'], 'Europe/Kyiv')).toBeNull();
  });
});

describe('computeAwards', () => {
  const player = (name: string, over: Partial<PackPlayerStats>): PackPlayerStats => ({
    uuid: `u-${name}`,
    name,
    hours: 0,
    deaths: 0,
    mobKills: 0,
    blocksMined: 0,
    itemsCrafted: 0,
    walkedKm: 0,
    flownKm: 0,
    swumKm: 0,
    ridKm: 0,
    jumps: 0,
    damageDealt: 0,
    damageTaken: 0,
    trades: 0,
    advancements: 0,
    lastSeen: null,
    ...over,
  });

  it('picks a winner per kind in order', () => {
    const awards = computeAwards([
      player('Steve_01', {
        deaths: 5,
        blocksMined: 100,
        walkedKm: 1,
        mobKills: 2,
        trades: 9,
        advancements: 1,
      }),
      player('Alex', {
        deaths: 1,
        blocksMined: 50,
        walkedKm: 2,
        flownKm: 1,
        swumKm: 1,
        ridKm: 1,
        mobKills: 8,
        trades: 3,
        advancements: 7,
      }),
    ]);
    expect(awards.map((a) => a.kind)).toEqual([
      'deaths',
      'miner',
      'explorer',
      'slayer',
      'trader',
      'achiever',
    ]);
    expect(awards.map((a) => [a.winner?.name, a.value])).toEqual([
      ['Steve_01', 5],
      ['Steve_01', 100],
      ['Alex', 5],
      ['Alex', 8],
      ['Steve_01', 9],
      ['Alex', 7],
    ]);
    expect(awards[0]!.winner).toEqual({ uuid: 'u-Steve_01', name: 'Steve_01' });
  });

  it('breaks ties by name', () => {
    const awards = computeAwards([
      player('Steve_02', { deaths: 2 }),
      player('Alex', { deaths: 2 }),
    ]);
    expect(awards[0]!.winner?.name).toBe('Alex');
  });

  it('gives null winners when everything is zero', () => {
    const awards = computeAwards([player('Alex', {}), player('Steve_01', {})]);
    expect(awards).toHaveLength(6);
    for (const a of awards) expect(a).toMatchObject({ winner: null, value: 0 });
    expect(computeAwards([])).toHaveLength(6);
  });
});
