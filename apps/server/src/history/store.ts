import {
  dayKey,
  RestartOutcomeSchema,
  zonedToUtc,
  type ActivityDay,
  type ChatMessage,
  type HistoryEvent,
  type HistoryEventKind,
  type HistoryRange,
  type PlayerDetail,
  type PlayerTotal,
  type RestartResult,
  type ScheduleSettings,
  type TpsPoint,
} from '@sd/shared';
import Database from 'better-sqlite3';
import type { LogEvent } from './parse.js';

const DAY_MS = 24 * 3600 * 1000;
const DEFAULT_SCHEDULE: ScheduleSettings = { enabled: true, time: '05:00' };

interface SessionRow {
  player: string;
  start: number;
  end: number | null;
}

interface EventRow {
  id: number;
  at: number;
  kind: HistoryEventKind;
  player: string | null;
  text: string | null;
}

/** Where the log tail stands; `polledAt` (epoch ms) is absent in states saved before rotation catch-up existed. */
export interface IngestState {
  inode: number | string;
  offset: number;
  polledAt?: number;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Keyset page condition: before (at, id) in `ORDER BY at DESC, id DESC`; no id = `at < ?`. */
function cursor(
  where: string[],
  args: (string | number)[],
  beforeMs: number,
  beforeId: number | undefined,
): void {
  if (beforeId === undefined) {
    where.push('at < ?');
    args.push(beforeMs);
  } else {
    where.push('(at < ? OR (at = ? AND id < ?))');
    args.push(beforeMs, beforeMs, beforeId);
  }
}

/** Minecraft history (events, sessions, TPS, ingest state, schedule) in its own SQLite file. */
export class HistoryStore {
  private readonly db: Database.Database;

  constructor(
    dbPath: string,
    private readonly tz: string,
    private readonly serverRunning: () => boolean,
  ) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('busy_timeout = 5000');
    // SQLite's lower()/LIKE are ASCII-only; chat search needs Unicode case folding.
    this.db.function('ulower', { deterministic: true }, (s: unknown) =>
      typeof s === 'string' ? s.toLocaleLowerCase('uk-UA') : s,
    );
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL, kind TEXT NOT NULL, player TEXT, text TEXT, meta TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS events_dedup
        ON events(at, kind, ifnull(player, ''), ifnull(text, ''));
      CREATE INDEX IF NOT EXISTS events_kind_at ON events(kind, at);
      CREATE INDEX IF NOT EXISTS events_player ON events(player);
      CREATE TABLE IF NOT EXISTS sessions(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER);
      CREATE INDEX IF NOT EXISTS sessions_player ON sessions(player, start);
      CREATE TABLE IF NOT EXISTS tps(
        at INTEGER PRIMARY KEY, tps REAL, mspt REAL, worst_dim TEXT, worst_tps REAL);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
    `);
  }

  private getSetting<T>(key: string): T | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : null;
  }

  private setSetting(key: string, value: unknown): void {
    this.db
      .prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)')
      .run(key, JSON.stringify(value));
  }

  private touchLastEvent(at: number): void {
    const prev = this.getSetting<number>('last_event_at');
    if (prev === null || at > prev) this.setSetting('last_event_at', at);
  }

  private insertRow(
    at: number,
    kind: string,
    player: string | null,
    text: string | null,
    meta: string | null,
  ): boolean {
    const r = this.db
      .prepare('INSERT OR IGNORE INTO events(at, kind, player, text, meta) VALUES (?,?,?,?,?)')
      .run(at, kind, player, text, meta);
    return r.changes > 0;
  }

  insert(ev: LogEvent): boolean {
    const run = this.db.transaction((e: LogEvent): boolean => {
      let ok: boolean;
      switch (e.kind) {
        case 'chat':
          ok = this.insertRow(e.at, 'chat', e.player, e.text, null);
          break;
        case 'advancement':
          ok = this.insertRow(e.at, 'advancement', e.player, e.title, e.type);
          break;
        case 'lag':
          ok = this.insertRow(e.at, 'lag', null, String(e.behindMs), String(e.ticks));
          break;
        default:
          ok = this.insertRow(e.at, e.kind, 'player' in e ? e.player : null, null, null);
      }
      if (!ok) return false;
      if (e.kind === 'join') {
        this.closeSessions(e.at, e.at, e.player);
        this.db
          .prepare('INSERT INTO sessions(player, start, end) VALUES (?, ?, NULL)')
          .run(e.player, e.at);
      } else if (e.kind === 'leave') {
        this.db
          .prepare(
            `UPDATE sessions SET end = ? WHERE id = (
               SELECT id FROM sessions WHERE player = ? AND end IS NULL AND start <= ?
               ORDER BY start DESC LIMIT 1)`,
          )
          .run(e.at, e.player, e.at);
      } else if (e.kind === 'server_start') {
        // Must run before touchLastEvent: it needs the last event of the previous run.
        this.closeSessions(this.previousRunEnd(e.at), e.at, null);
      } else if (e.kind === 'server_stop') {
        this.closeSessions(e.at, e.at, null);
      }
      this.touchLastEvent(e.at);
      return true;
    });
    return run(ev);
  }

  /**
   * Ends the open sessions (of `player`, or everyone's) that started by `upTo`, the time of the
   * closing event, at `end`; a session never ends before it starts. Sessions starting after the
   * event (out-of-order input) stay open.
   */
  private closeSessions(end: number, upTo: number, player: string | null): void {
    const set = 'UPDATE sessions SET end = MAX(start, ?) WHERE end IS NULL AND start <= ?';
    if (player === null) {
      this.db.prepare(set).run(end, upTo);
    } else {
      this.db.prepare(`${set} AND player = ?`).run(end, upTo, player);
    }
  }

  /**
   * A `server_start` with sessions still open means the previous run ended without `Stopping
   * server` (crash, OOM, kill, power loss): those players were last seen at the last logged
   * event, or the newest TPS sample of that run if later, never after the new start.
   */
  private previousRunEnd(startAt: number): number {
    const last = this.getSetting<number>('last_event_at');
    const tps = this.db.prepare('SELECT MAX(at) AS at FROM tps WHERE at < ?').get(startAt) as {
      at: number | null;
    };
    const end = Math.max(last ?? -Infinity, tps.at ?? -Infinity);
    return Number.isFinite(end) ? Math.min(end, startAt) : startAt;
  }

  recordTps(p: TpsPoint): void {
    this.db
      .prepare('INSERT OR REPLACE INTO tps(at, tps, mspt, worst_dim, worst_tps) VALUES (?,?,?,?,?)')
      .run(p.at, p.tps, p.mspt, p.worstDim, p.worstTps);
  }

  pruneTps(olderThanMs: number): void {
    this.db.prepare('DELETE FROM tps WHERE at < ?').run(olderThanMs);
  }

  tps(sinceMs: number): TpsPoint[] {
    return this.db
      .prepare(
        `SELECT at, tps, mspt, worst_dim AS worstDim, worst_tps AS worstTps
         FROM tps WHERE at >= ? ORDER BY at`,
      )
      .all(sinceMs) as TpsPoint[];
  }

  recordRestart(r: RestartResult): void {
    const text = r.durationSec === null ? r.outcome : `${r.outcome} ${r.durationSec}`;
    this.insertRow(r.at, 'restart', null, text, null);
  }

  /** The newest recorded restart result; null when there is none or its text is unreadable. */
  lastRestart(): RestartResult | null {
    const row = this.db
      .prepare(
        "SELECT at, text FROM events WHERE kind = 'restart' ORDER BY at DESC, id DESC LIMIT 1",
      )
      .get() as { at: number; text: string | null } | undefined;
    if (!row) return null;
    const [outcome, duration] = (row.text ?? '').trim().split(/\s+/);
    const parsed = RestartOutcomeSchema.safeParse(outcome);
    if (!parsed.success) return null;
    const sec = duration !== undefined && /^\d+(\.\d+)?$/.test(duration) ? Number(duration) : null;
    return { at: row.at, outcome: parsed.data, durationSec: sec };
  }

  getIngest(): IngestState | null {
    return this.getSetting('ingest');
  }

  setIngest(s: IngestState): void {
    this.setSetting('ingest', s);
  }

  isBackfilled(): boolean {
    return this.getSetting<boolean>('backfilled') === true;
  }

  markBackfilled(): void {
    this.setSetting('backfilled', true);
  }

  getSchedule(): ScheduleSettings {
    return this.getSetting<ScheduleSettings>('schedule') ?? { ...DEFAULT_SCHEDULE };
  }

  setSchedule(s: ScheduleSettings): void {
    this.setSetting('schedule', s);
  }

  /** End of a session for duration purposes; an open one runs to now (server up) or the last event. */
  private effectiveEnd(s: SessionRow, now: number): number {
    if (s.end !== null) return s.end;
    if (this.serverRunning()) return now;
    const last = this.getSetting<number>('last_event_at') ?? s.start;
    return Math.max(s.start, Math.min(now, last));
  }

  playerTotals(range: HistoryRange, now: number): PlayerTotal[] {
    const lower = range === 'week' ? now - 7 * DAY_MS : range === 'month' ? now - 30 * DAY_MS : 0;
    const rows = this.db
      .prepare('SELECT player, start, end FROM sessions WHERE end IS NULL OR end > ?')
      .all(lower) as SessionRow[];
    const acc = new Map<string, PlayerTotal>();
    for (const s of rows) {
      const end = Math.min(this.effectiveEnd(s, now), now);
      const start = Math.max(s.start, lower);
      if (end <= start) continue;
      const t = acc.get(s.player) ?? { player: s.player, seconds: 0, sessions: 0, lastSeen: 0 };
      t.seconds += (end - start) / 1000;
      t.sessions += 1;
      t.lastSeen = Math.max(t.lastSeen, end);
      acc.set(s.player, t);
    }
    return [...acc.values()].sort((a, b) => b.seconds - a.seconds);
  }

  activity(now: number): ActivityDay[] {
    const rows = this.db
      .prepare('SELECT player, start, end FROM sessions ORDER BY start')
      .all() as SessionRow[];
    if (rows.length === 0) return [];
    const perDay = new Map<string, number>();
    for (const s of rows) {
      const end = Math.min(this.effectiveEnd(s, now), now);
      let cur = s.start;
      while (cur < end) {
        const key = dayKey(cur, this.tz);
        const next = Math.min(end, this.nextDayStart(key));
        perDay.set(key, (perDay.get(key) ?? 0) + (next - cur) / 1000);
        cur = next;
      }
    }
    const out: ActivityDay[] = [];
    const today = dayKey(now, this.tz);
    let key = dayKey(rows[0]!.start, this.tz);
    while (key <= today) {
      out.push({ day: key, seconds: perDay.get(key) ?? 0 });
      key = this.addDays(key, 1);
    }
    return out;
  }

  private addDays(key: string, n: number): string {
    const [y, m, d] = key.split('-').map(Number) as [number, number, number];
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }

  private dayStart(key: string): number {
    const [y, m, d] = key.split('-').map(Number) as [number, number, number];
    return zonedToUtc(y, m, d, 0, 0, this.tz);
  }

  private nextDayStart(key: string): number {
    return this.dayStart(this.addDays(key, 1));
  }

  /**
   * Newest first. The page cursor is `beforeMs` (+ `beforeId`): rows strictly older than the
   * last one shown in (at, id) order, so rows sharing its millisecond are not skipped. Without
   * `beforeId` it is the older `at < beforeMs`.
   */
  events(
    beforeMs: number | null,
    limit: number,
    opts: { kind?: HistoryEventKind; sinceMs?: number; beforeId?: number } = {},
  ): HistoryEvent[] {
    const where = ["kind <> 'chat'"];
    const args: (string | number)[] = [];
    if (beforeMs !== null) cursor(where, args, beforeMs, opts.beforeId);
    if (opts.kind !== undefined) {
      where.push('kind = ?');
      args.push(opts.kind);
    }
    if (opts.sinceMs !== undefined) {
      where.push('at >= ?');
      args.push(opts.sinceMs);
    }
    args.push(limit);
    return this.db
      .prepare(
        `SELECT id, at, kind, player, text FROM events WHERE ${where.join(' AND ')}
         ORDER BY at DESC, id DESC LIMIT ?`,
      )
      .all(...args) as EventRow[];
  }

  chat(q: {
    text?: string;
    player?: string;
    day?: string;
    beforeMs?: number | null;
    beforeId?: number;
    limit: number;
  }): ChatMessage[] {
    const where = ["kind = 'chat'"];
    const args: (string | number)[] = [];
    if (q.beforeMs !== undefined && q.beforeMs !== null) {
      cursor(where, args, q.beforeMs, q.beforeId);
    }
    if (q.player) {
      where.push('player = ?');
      args.push(q.player);
    }
    if (q.day) {
      where.push('at >= ? AND at < ?');
      args.push(this.dayStart(q.day), this.nextDayStart(q.day));
    }
    if (q.text) {
      where.push("ulower(text) LIKE ulower(?) ESCAPE '\\'");
      args.push(`%${escapeLike(q.text)}%`);
    }
    args.push(q.limit);
    return this.db
      .prepare(
        `SELECT id, at, player, text FROM events WHERE ${where.join(' AND ')}
         ORDER BY at DESC, id DESC LIMIT ?`,
      )
      .all(...args) as ChatMessage[];
  }

  player(nick: string, now: number): PlayerDetail | null {
    const bounds = this.db
      .prepare('SELECT MIN(at) AS first, MAX(at) AS last FROM events WHERE player = ?')
      .get(nick) as { first: number | null; last: number | null };
    if (bounds.first === null || bounds.last === null) return null;
    const all = this.db
      .prepare('SELECT player, start, end FROM sessions WHERE player = ? ORDER BY start DESC')
      .all(nick) as SessionRow[];
    let totalSeconds = 0;
    let lastSeen = bounds.last;
    for (const s of all) {
      const end = Math.min(this.effectiveEnd(s, now), now);
      totalSeconds += Math.max(0, end - s.start) / 1000;
      if (s.end === null) lastSeen = Math.max(lastSeen, end);
    }
    const advancements = this.db
      .prepare(
        `SELECT at, text AS title, meta AS type FROM events
         WHERE kind = 'advancement' AND player = ? ORDER BY at, id`,
      )
      .all(nick) as PlayerDetail['advancements'];
    // "in game" (end null) only while the server runs; once stopped, the same end as the totals.
    const running = this.serverRunning();
    return {
      player: nick,
      firstSeen: bounds.first,
      lastSeen,
      totalSeconds,
      sessions: all.slice(0, 50).map((s) => ({
        start: s.start,
        end: s.end ?? (running ? null : Math.min(this.effectiveEnd(s, now), now)),
      })),
      advancements,
    };
  }

  close(): void {
    this.db.close();
  }
}
