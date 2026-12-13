import type { Dirent } from 'node:fs';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  HallOfFameEntry,
  PackDetail,
  PackPlayerStats,
  PackSummary,
  PacksAll,
  PacksList,
} from '@sd/shared';
import {
  computeAwards,
  countAdvancements,
  detectLoader,
  nameFor,
  parsePlayerStats,
  periodFromLogs,
  readNameMaps,
} from './parse.js';

export interface PacksLogger {
  warn(obj: object, msg: string): void;
}

export interface PacksServiceOptions {
  /** Folder whose direct subfolders are packs. */
  dir: string;
  /** Folder name of the running pack. */
  current: string | null;
  /** Zone the dates in log file names are in. */
  tz: string;
  logger: PacksLogger;
  now?: () => number;
  refreshMs?: number;
  /** How often the current pack's world size is recomputed (old packs: once). */
  worldSizeMs?: number;
}

type PacksAllOk = Extract<PacksAll, { status: 'ok' }>;
type PacksListOk = Extract<PacksList, { status: 'ok' }>;

interface PackEntry {
  detail: PackDetail;
  /** Count and newest mtime of the files in `stats/` and `advancements/`. */
  changeKey: string;
  /** When `worldBytes` was computed. */
  worldAt: number;
}

type State =
  | { status: 'scanning' }
  | { status: 'not_configured' }
  | { status: 'ok'; packs: Map<string, PackEntry>; list: PacksListOk; all: PacksAllOk };

/** Players with under 1 minute (1200 ticks) of play time are hidden. */
const MIN_HOURS = 1200 / 72_000;
/** The folder name `all` is reserved for `/api/packs/all`. */
const RESERVED = 'all';

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const byVersionDesc = (a: string, b: string) => b.localeCompare(a, 'en', { numeric: true });
const byId = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** Directory entries (symlinks are reported as such, never followed); [] if unreadable. */
async function entries(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

async function isDir(path: string): Promise<boolean> {
  return (await lstat(path).catch(() => null))?.isDirectory() ?? false;
}

/** `level-name` from server.properties; only a plain folder name, so it never leaves the pack. */
function levelName(props: string | null): string {
  const name = props && /^[ \t]*level-name[ \t]*[=:][ \t]*(.*?)\s*$/m.exec(props)?.[1];
  return name && name !== '.' && name !== '..' && !/[/\\]/.test(name) ? name : 'world';
}

/** Changes when a file in `stats/` or `advancements/` is added, removed or rewritten. */
async function changeKey(level: string): Promise<string> {
  let count = 0;
  let newest = 0;
  for (const sub of ['stats', 'advancements']) {
    const dir = join(level, sub);
    for (const e of await entries(dir)) {
      if (!e.isFile()) continue;
      const st = await lstat(join(dir, e.name)).catch(() => null);
      if (!st) continue;
      count++;
      newest = Math.max(newest, st.mtimeMs);
    }
  }
  return `${count}:${newest}`;
}

/** Sum of file sizes below `dir`; symlinks are skipped. */
async function dirBytes(dir: string): Promise<number> {
  let total = 0;
  for (const e of await entries(dir)) {
    const path = join(dir, e.name);
    if (e.isDirectory()) total += await dirBytes(path);
    else if (e.isFile()) total += (await lstat(path).catch(() => null))?.size ?? 0;
  }
  return total;
}

async function versionDirs(dir: string): Promise<string[]> {
  return (await entries(dir))
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort(byVersionDesc);
}

/** Counters below 0 (or not finite) become 0, so the output always fits the shared schema. */
function clampCounters(p: PackPlayerStats): PackPlayerStats {
  const out: Record<string, unknown> = { ...p };
  for (const [k, v] of Object.entries(p)) {
    if (k !== 'lastSeen' && typeof v === 'number') out[k] = Number.isFinite(v) && v > 0 ? v : 0;
  }
  return out as PackPlayerStats;
}

/** Current pack first, then by the end (or start) of the period, newest first; no period last. */
function packOrder(a: PackSummary, b: PackSummary): number {
  if (a.current !== b.current) return a.current ? -1 : 1;
  const ka = a.period ? (a.period.end ?? a.period.start) : null;
  const kb = b.period ? (b.period.end ?? b.period.start) : null;
  if (ka !== kb) {
    if (ka === null) return 1;
    if (kb === null) return -1;
    return kb - ka;
  }
  return byId(a.id, b.id);
}

/**
 * Players across packs: records with the same uuid, or the same name ignoring case, are one
 * player. The shown name is the one from the pack where that player has the most hours.
 */
export function hallOfFame(
  packs: PackDetail[],
): Pick<PacksAllOk, 'hallOfFame' | 'awards' | 'totals'> {
  const records = packs.flatMap((d) => d.players.map((p) => ({ pack: d.summary.id, p })));
  const parent = records.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const firstWith = new Map<string, number>();
  records.forEach((r, i) => {
    for (const key of [`uuid:${r.p.uuid}`, `name:${r.p.name.toLowerCase()}`]) {
      const j = firstWith.get(key);
      if (j === undefined) firstWith.set(key, i);
      else parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, typeof records>();
  records.forEach((r, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), r]);
  });

  const merged: { entry: HallOfFameEntry; stats: PackPlayerStats }[] = [];
  for (const group of groups.values()) {
    // No prototype: a pack folder may be called `constructor` or `__proto__`.
    const hours: Record<string, number> = Object.create(null) as Record<string, number>;
    for (const r of group) hours[r.pack] = (hours[r.pack] ?? 0) + r.p.hours;
    const shown = group.reduce((best, r) =>
      hours[r.pack]! > hours[best.pack]! || (r.pack === best.pack && r.p.hours > best.p.hours)
        ? r
        : best,
    ).p;
    const stats: Record<string, unknown> = { ...shown };
    for (const [k, v] of Object.entries(shown)) {
      if (typeof v !== 'number') continue;
      const values = group.map((r) => r.p[k as keyof PackPlayerStats] as number | null);
      stats[k] =
        k === 'lastSeen'
          ? Math.max(...values.map((x) => x ?? 0))
          : values.reduce<number>((a, x) => a + (x ?? 0), 0);
    }
    const total = Object.values(hours).reduce((a, h) => a + h, 0);
    merged.push({
      entry: {
        name: shown.name,
        uuids: [...new Set(group.map((r) => r.p.uuid))],
        hours: { ...hours },
        total,
      },
      stats: stats as PackPlayerStats,
    });
  }
  const entries = merged.map((m) => m.entry).sort((a, b) => b.total - a.total || byName(a, b));
  return {
    hallOfFame: entries,
    awards: computeAwards(merged.map((m) => m.stats)),
    totals: {
      packs: packs.length,
      players: entries.length,
      hours: entries.reduce((a, e) => a + e.total, 0),
    },
  };
}

/**
 * Stats of every pack in `dir`, kept in memory. The current pack is reread on every refresh
 * (world size at most every `worldSizeMs`), other packs only when their stats files change.
 */
export class PacksService {
  private readonly dir: string;
  private readonly current: string | null;
  private readonly tz: string;
  private readonly log: PacksLogger;
  private readonly now: () => number;
  private readonly refreshMs: number;
  private readonly worldSizeMs: number;
  private state: State = { status: 'scanning' };
  private running: Promise<void> | null = null;
  private timer: NodeJS.Timeout | undefined;

  constructor(opts: PacksServiceOptions) {
    this.dir = opts.dir;
    this.current = opts.current;
    this.tz = opts.tz;
    this.log = opts.logger;
    this.now = opts.now ?? Date.now;
    this.refreshMs = opts.refreshMs ?? 600_000;
    this.worldSizeMs = opts.worldSizeMs ?? 3_600_000;
  }

  start(): void {
    if (this.timer) return;
    const run = () => {
      this.refresh().catch((err: unknown) => this.log.warn({ err }, 'packs refresh failed'));
    };
    run();
    this.timer = setInterval(run, this.refreshMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  list(): PacksList {
    return this.state.status === 'ok' ? this.state.list : this.state;
  }

  all(): PacksAll {
    return this.state.status === 'ok' ? this.state.all : this.state;
  }

  /** Only ids found by the last scan; anything else (paths included) is null. */
  detail(id: string): PackDetail | null {
    return this.state.status === 'ok' ? (this.state.packs.get(id)?.detail ?? null) : null;
  }

  /** A call during a running scan joins it. */
  refresh(): Promise<void> {
    this.running ??= this.scan().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async scan(): Promise<void> {
    let dirents: Dirent[];
    try {
      dirents = await readdir(this.dir, { withFileTypes: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        this.log.warn({ err, dir: this.dir }, 'packs dir unreadable');
        // A transient error keeps the last good data.
        if (this.state.status === 'ok') return;
      }
      this.state = { status: 'not_configured' };
      return;
    }
    if (this.current !== null && !dirents.some((e) => e.isDirectory() && e.name === this.current)) {
      this.log.warn({ dir: this.dir }, `MC_PACK "${this.current}" not found in PACKS_DIR`);
    }
    const prev = this.state.status === 'ok' ? this.state.packs : new Map<string, PackEntry>();
    const packs = new Map<string, PackEntry>();
    for (const e of dirents) {
      if (!e.isDirectory() || e.name === RESERVED || e.name.startsWith('.')) continue;
      const old = prev.get(e.name);
      try {
        const entry = await this.scanPack(e.name, old);
        if (entry) packs.set(e.name, entry);
      } catch (err) {
        this.log.warn({ err, pack: e.name }, 'pack scan failed');
        if (old) packs.set(e.name, old);
      }
    }
    // List order also breaks hall-of-fame ties, so it does not depend on readdir order.
    const details = [...packs.values()]
      .map((p) => p.detail)
      .sort((a, b) => packOrder(a.summary, b.summary));
    const summaries = details.map((d) => d.summary);
    const current = this.current !== null && packs.has(this.current) ? this.current : null;
    this.state = {
      status: 'ok',
      packs,
      list: { status: 'ok', current, packs: summaries },
      all: { status: 'ok', packs: summaries, ...hallOfFame(details) },
    };
  }

  /** null when the folder is not a pack (no server.properties and no `<level>/stats`). */
  private async scanPack(id: string, prev: PackEntry | undefined): Promise<PackEntry | null> {
    const root = join(this.dir, id);
    const props = await readText(join(root, 'server.properties'));
    const level = join(root, levelName(props));
    if (props === null && !(await isDir(join(level, 'stats')))) return null;

    const isCurrent = id === this.current;
    const key = await changeKey(level);
    if (prev && !isCurrent && !prev.detail.summary.current && prev.changeKey === key) return prev;

    const names = readNameMaps(
      await readText(join(root, 'usercache.json')),
      await readText(join(root, 'usernamecache.json')),
    );
    const { players, mtimes } = await this.readPlayers(level, names);
    players.sort((a, b) => b.hours - a.hours || byName(a, b));

    const loader = detectLoader(
      (await entries(root)).map((e) => e.name),
      {
        neoforge: await versionDirs(join(root, 'libraries', 'net', 'neoforged', 'neoforge')),
        forge: await versionDirs(join(root, 'libraries', 'net', 'minecraftforge', 'forge')),
      },
    );
    const mods = (await entries(join(root, 'mods'))).filter(
      (e) => !e.isDirectory() && e.name.endsWith('.jar'),
    ).length;
    const logs = (await entries(join(root, 'logs'))).map((e) => e.name);
    let dated: { start: number; end: number } | null = periodFromLogs(logs, this.tz);
    if (dated && logs.includes('latest.log')) {
      // mtime only: the log itself is never read.
      const st = await lstat(join(root, 'logs', 'latest.log')).catch(() => null);
      if (st?.isFile()) dated = { start: dated.start, end: Math.max(dated.end, st.mtimeMs) };
    }
    dated ??= mtimes.length > 0 ? { start: Math.min(...mtimes), end: Math.max(...mtimes) } : null;
    const period = dated && { start: dated.start, end: isCurrent ? null : dated.end };

    const now = this.now();
    const sizeDue = !prev || (isCurrent && now - prev.worldAt >= this.worldSizeMs);
    const worldBytes = sizeDue
      ? (await isDir(level))
        ? await dirBytes(level)
        : null
      : prev.detail.summary.worldBytes;

    const summary: PackSummary = {
      id,
      current: isCurrent,
      period,
      loader,
      mods,
      worldBytes,
      players: players.length,
      totalHours: players.reduce((a, p) => a + p.hours, 0),
    };
    return {
      detail: { summary, players, awards: computeAwards(players) },
      changeKey: key,
      worldAt: sizeDue ? now : prev.worldAt,
    };
  }

  /** Visible players, plus the mtimes of all stats files (period fallback). */
  private async readPlayers(
    level: string,
    names: Map<string, string>,
  ): Promise<{ players: PackPlayerStats[]; mtimes: number[] }> {
    const dir = join(level, 'stats');
    const players: PackPlayerStats[] = [];
    const mtimes: number[] = [];
    for (const e of await entries(dir)) {
      if (!e.isFile() || !e.name.endsWith('.json')) continue;
      const uuid = e.name.slice(0, -'.json'.length);
      const file = join(dir, e.name);
      let player: PackPlayerStats;
      try {
        const { mtimeMs } = await lstat(file);
        mtimes.push(mtimeMs);
        player = parsePlayerStats(
          await readFile(file, 'utf8'),
          uuid,
          nameFor(names, uuid),
          mtimeMs,
        );
      } catch (err) {
        this.log.warn({ err, file }, 'skipping unreadable pack stats file');
        continue;
      }
      player.advancements = await this.readAdvancements(join(level, 'advancements', e.name));
      const clean = clampCounters(player);
      if (clean.hours >= MIN_HOURS) players.push(clean);
    }
    return { players, mtimes };
  }

  /** 0 when the file is missing; a broken file also warns. */
  private async readAdvancements(file: string): Promise<number> {
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.log.warn({ err, file }, 'skipping unreadable pack advancements file');
      }
      return 0;
    }
    try {
      return countAdvancements(text);
    } catch (err) {
      this.log.warn({ err, file }, 'skipping unreadable pack advancements file');
      return 0;
    }
  }
}
