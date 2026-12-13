import {
  type PackAward,
  type PackAwardKind,
  type PackPlayerStats,
  type PackSummary,
  zonedToUtc,
} from '@sd/shared';

type Counters = Record<string, unknown>;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function parseJson(json: string): unknown {
  return JSON.parse(json) as unknown;
}

/** Sum of the named keys of `from`; missing and non-number values count as 0. */
function sum(from: Counters, keys: string[]): number {
  let total = 0;
  for (const k of keys) {
    const v = from[k];
    if (typeof v === 'number' && Number.isFinite(v)) total += v;
  }
  return total;
}

function sumAll(from: unknown): number {
  return isObject(from) ? sum(from, Object.keys(from)) : 0;
}

const CM_PER_KM = 100_000;
const TICKS_PER_HOUR = 72_000;

const km = (custom: Counters, names: string[]): number =>
  sum(
    custom,
    names.map((n) => `minecraft:${n}_one_cm`),
  ) / CM_PER_KM;

/** Throws on invalid JSON or when `stats` is missing or not an object. */
export function parsePlayerStats(
  json: string,
  uuid: string,
  name: string,
  mtimeMs: number,
): PackPlayerStats {
  const root = parseJson(json);
  if (!isObject(root) || !isObject(root.stats)) throw new Error('stats object missing');
  const stats = root.stats;
  const custom = isObject(stats['minecraft:custom']) ? stats['minecraft:custom'] : {};
  const count = (key: string) => sum(custom, [`minecraft:${key}`]);
  return {
    uuid,
    name,
    hours: count('play_time') / TICKS_PER_HOUR,
    deaths: count('deaths'),
    mobKills: count('mob_kills'),
    blocksMined: sumAll(stats['minecraft:mined']),
    itemsCrafted: sumAll(stats['minecraft:crafted']),
    walkedKm: km(custom, ['walk', 'sprint', 'crouch']),
    flownKm: km(custom, ['fly', 'aviate']),
    swumKm: km(custom, ['swim', 'walk_under_water', 'walk_on_water']),
    ridKm: km(custom, ['boat', 'minecart', 'horse', 'pig', 'strider']),
    jumps: count('jump'),
    damageDealt: count('damage_dealt') / 10,
    damageTaken: count('damage_taken') / 10,
    trades: count('traded_with_villager'),
    advancements: 0,
    lastSeen: mtimeMs,
  };
}

/** Completed advancements, without recipes, mod tab roots and `DataVersion`. */
export function countAdvancements(json: string): number {
  const root = parseJson(json);
  if (!isObject(root)) throw new Error('advancements object expected');
  let n = 0;
  for (const [key, value] of Object.entries(root)) {
    if (key === 'DataVersion' || !isObject(value) || value.done !== true) continue;
    const path = key.slice(key.indexOf(':') + 1);
    if (path.startsWith('recipes/') || path === 'root' || path.endsWith('/root')) continue;
    n++;
  }
  return n;
}

/** uuid → name. `usercache.json` wins over `usernamecache.json`; unreadable input is ignored. */
export function readNameMaps(
  usercache: string | null,
  usernamecache: string | null,
): Map<string, string> {
  const map = new Map<string, string>();
  const read = (text: string | null, fill: (v: unknown) => void) => {
    if (text === null) return;
    try {
      fill(parseJson(text));
    } catch {
      /* unreadable cache: fall back to the other source */
    }
  };
  read(usernamecache, (v) => {
    if (!isObject(v)) return;
    for (const [uuid, name] of Object.entries(v)) {
      if (typeof name === 'string' && name) map.set(uuid, name);
    }
  });
  read(usercache, (v) => {
    if (!Array.isArray(v)) return;
    for (const e of v as unknown[]) {
      if (isObject(e) && typeof e.uuid === 'string' && typeof e.name === 'string' && e.name) {
        map.set(e.uuid, e.name);
      }
    }
  });
  return map;
}

/** Name for the uuid, defaulting to its first 8 characters. */
export function nameFor(names: Map<string, string>, uuid: string): string {
  return names.get(uuid) ?? uuid.slice(0, 8);
}

export function detectLoader(
  rootEntries: string[],
  libraryDirs: { neoforge: string[]; forge: string[] },
): PackSummary['loader'] {
  for (const e of rootEntries) {
    const m = /^neoforge-(.+)-installer\.jar$/.exec(e);
    if (m) return { name: 'NeoForge', version: m[1]! };
  }
  const neo = libraryDirs.neoforge[0];
  if (neo) return { name: 'NeoForge', version: neo };
  const forge = libraryDirs.forge[0];
  if (forge) return { name: 'Forge', version: forge.slice(forge.indexOf('-') + 1) };
  for (const e of rootEntries) {
    const m = /^fabric-server-mc\.[^-]+-loader\.([^-]+)-.*\.jar$/.exec(e);
    if (m) return { name: 'Fabric', version: m[1]! };
  }
  return null;
}

/** First and last day (whole days in `tz`) among `YYYY-MM-DD-N.log.gz` names; null if none. */
export function periodFromLogs(
  logNames: string[],
  tz: string,
): { start: number; end: number } | null {
  const days: string[] = [];
  for (const n of logNames) {
    const m = /^(\d{4})-(\d{2})-(\d{2})-\d+\.log\.gz$/.exec(n);
    if (m) days.push(`${m[1]}-${m[2]}-${m[3]}`);
  }
  if (days.length === 0) return null;
  days.sort();
  const first = days[0]!.split('-').map(Number) as [number, number, number];
  const last = days[days.length - 1]!.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(last[0], last[1] - 1, last[2] + 1));
  return {
    start: zonedToUtc(first[0], first[1], first[2], 0, 0, tz),
    end: zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, tz) - 1,
  };
}

const AWARD_VALUE: Record<PackAwardKind, (p: PackPlayerStats) => number> = {
  deaths: (p) => p.deaths,
  miner: (p) => p.blocksMined,
  explorer: (p) => p.walkedKm + p.flownKm + p.swumKm + p.ridKm,
  slayer: (p) => p.mobKills,
  trader: (p) => p.trades,
  achiever: (p) => p.advancements,
};

const byName = (a: PackPlayerStats, b: PackPlayerStats) =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/** Six awards in fixed order. Ties go to the alphabetically first name; all-zero means no winner. */
export function computeAwards(players: PackPlayerStats[]): PackAward[] {
  return (Object.keys(AWARD_VALUE) as PackAwardKind[]).map((kind) => {
    let best: PackPlayerStats | null = null;
    let bestValue = 0;
    for (const p of players) {
      const v = AWARD_VALUE[kind](p);
      if (v > bestValue || (v === bestValue && v > 0 && best && byName(p, best) < 0)) {
        best = p;
        bestValue = v;
      }
    }
    return {
      kind,
      winner: best ? { uuid: best.uuid, name: best.name } : null,
      value: bestValue,
    };
  });
}
