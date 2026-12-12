import { createReadStream } from 'node:fs';
import { open, readdir, stat, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { StringDecoder } from 'node:string_decoder';
import { createGunzip } from 'node:zlib';
import { parseLogLine } from './parse.js';
import type { HistoryStore, IngestState } from './store.js';

const ARCHIVE_RE = /^(\d{4}-\d{2}-\d{2})-(\d+)\.log\.gz$/;
const NEWLINE = 0x0a;
/** Archives touched this long before the last successful poll are still re-read on rotation. */
const MTIME_SLACK_MS = 60_000;
/** A half-written or not yet written archive is waited for this many polls before going on. */
const MAX_ROTATION_ATTEMPTS = 3;

export interface IngestLogger {
  debug(obj: object, msg: string): void;
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export interface LogIngestorDeps {
  dir: string;
  store: HistoryStore;
  tz: string;
  pollMs?: number;
  logger?: IngestLogger;
}

const silent: IngestLogger = { debug() {}, info() {}, warn() {} };

/**
 * Feeds Minecraft logs into the history store: a one-time backfill of `*.log.gz` archives plus
 * `latest.log`, then polling of `latest.log` with rotation handling. Files are always fed oldest
 * to newest and lines in file order (the store's session bookkeeping needs chronological input);
 * `HistoryStore.insert` drops anything already seen, so re-reading overlaps is safe.
 */
export class LogIngestor {
  private readonly dir: string;
  private readonly store: HistoryStore;
  private readonly tz: string;
  private readonly pollMs: number;
  private readonly log: IngestLogger;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private missing = false;
  private rotationAttempts = 0;

  constructor(deps: LogIngestorDeps) {
    this.dir = deps.dir;
    this.store = deps.store;
    this.tz = deps.tz;
    this.pollMs = deps.pollMs ?? 5000;
    this.log = deps.logger ?? silent;
  }

  /**
   * One-time import of everything in the logs dir. While the dir does not exist (Minecraft
   * never started yet, volume not mounted) it is not marked done, so it runs once it appears.
   */
  async backfill(): Promise<{ files: number; events: number }> {
    if (this.store.isBackfilled()) return { files: 0, events: 0 };
    if (!(await this.dirExists())) return { files: 0, events: 0 };
    let files = 0;
    let events = 0;
    for (const name of await this.archives()) {
      try {
        events += await this.readArchive(name);
        files++;
      } catch (err) {
        this.log.warn({ file: name, err }, 'skipping unreadable minecraft log archive');
      }
    }
    const handle = await this.openLatest();
    if (handle) {
      try {
        const st = await handle.stat({ bigint: true });
        const read = await this.readTail(handle, 0);
        events += read.events;
        files++;
        this.store.setIngest({
          inode: String(st.ino),
          offset: read.offset,
          polledAt: Date.now(),
        });
      } finally {
        await handle.close();
      }
    }
    this.store.markBackfilled();
    this.log.info({ files, events }, 'minecraft log backfill done');
    return { files, events };
  }

  /** Backfills, then polls until `stop()`; a failed backfill is retried by the polls. */
  async start(): Promise<void> {
    try {
      await this.backfill();
    } catch (err) {
      this.log.warn({ err }, 'minecraft log backfill failed; retrying on the next poll');
    }
    if (this.stopped) return;
    this.schedule(this.store.isBackfilled() ? 0 : this.pollMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(delay: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.poll()
        .catch((err) => this.log.warn({ err }, 'minecraft log poll failed'))
        .finally(() => this.schedule(this.pollMs));
    }, delay);
    this.timer.unref();
  }

  /** One polling step; public so tests can drive it without timers. */
  async poll(): Promise<void> {
    if (this.stopped) return;
    if (!this.store.isBackfilled()) {
      await this.backfill(); // reads latest.log too; the next poll tails it
      return;
    }
    const handle = await this.openLatest();
    if (!handle) return;
    try {
      const st = await handle.stat({ bigint: true });
      const inode = String(st.ino);
      const size = Number(st.size);
      const state = this.store.getIngest();
      let from = 0;
      if (state) {
        // An archive written after the last poll also means a rotation (the inode may be reused).
        const rotated =
          String(state.inode) !== inode ||
          size < state.offset ||
          (await this.archivedSince(state.polledAt));
        if (rotated) {
          if (!(await this.catchUpArchives(state))) return;
        } else {
          from = state.offset;
        }
      }
      if (this.stopped) return;
      const read = await this.readTail(handle, from);
      this.store.setIngest({ inode, offset: read.offset, polledAt: Date.now() });
      this.rotationAttempts = 0;
    } finally {
      await handle.close();
    }
  }

  /** Whether the newest archive was written after `polledAt` (unknown poll time: no). */
  private async archivedSince(polledAt: number | undefined): Promise<boolean> {
    if (polledAt === undefined) return false;
    const newest = (await this.archives()).at(-1);
    return newest !== undefined && Math.floor(await this.mtime(newest)) > polledAt;
  }

  /**
   * Re-reads archives that may hold lines we never saw; false = retry on the next poll.
   * log4j2 renames latest.log first and gzips it in the background, so a rotation can be seen
   * before its archive exists: with no archive touched since the last poll, wait for it.
   * Waiting and half-written archives share one limit of polls, after which it goes on.
   */
  private async catchUpArchives(state: IngestState): Promise<boolean> {
    const names = await this.archives();
    const newest = names[names.length - 1];
    const since = state.polledAt !== undefined ? state.polledAt - MTIME_SLACK_MS : null;
    const wanted: string[] = [];
    let fresh = 0;
    for (const name of names) {
      const isFresh = since !== null && (await this.mtime(name)) >= since;
      if (isFresh) fresh++;
      if (isFresh || name === newest) wanted.push(name);
    }
    if (since !== null && fresh === 0 && ++this.rotationAttempts < MAX_ROTATION_ATTEMPTS) {
      this.log.debug({ dir: this.dir }, 'minecraft log rotated; waiting for its archive');
      return false;
    }
    let failed = false;
    for (const name of wanted) {
      if (this.stopped) return false;
      try {
        await this.readArchive(name);
      } catch (err) {
        failed = true;
        this.log.warn({ file: name, err }, 'minecraft log archive not readable yet');
      }
    }
    if (failed && ++this.rotationAttempts < MAX_ROTATION_ATTEMPTS) return false;
    return true;
  }

  private async dirExists(): Promise<boolean> {
    try {
      await stat(this.dir);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      this.noteMissing();
      return false;
    }
  }

  /** One `debug` per streak of the logs dir or latest.log being absent. */
  private noteMissing(): void {
    if (!this.missing) this.log.debug({ dir: this.dir }, 'minecraft logs not found');
    this.missing = true;
  }

  private async mtime(name: string): Promise<number> {
    try {
      return (await stat(join(this.dir, name))).mtimeMs;
    } catch {
      return 0;
    }
  }

  /** Archive names oldest to newest (by date, then rotation number). */
  private async archives(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    return names
      .filter((n) => ARCHIVE_RE.test(n))
      .sort((a, b) => {
        const [, da, na] = ARCHIVE_RE.exec(a)!;
        const [, db, nb] = ARCHIVE_RE.exec(b)!;
        return da! === db! ? Number(na) - Number(nb) : da! < db! ? -1 : 1;
      });
  }

  /** Opens latest.log, logging one `debug` per streak of it being absent. */
  private async openLatest(): Promise<FileHandle | null> {
    try {
      const handle = await open(join(this.dir, 'latest.log'), 'r');
      this.missing = false;
      return handle;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      this.noteMissing();
      return null;
    }
  }

  private ingestLine(line: string): boolean {
    const ev = parseLogLine(line.endsWith('\r') ? line.slice(0, -1) : line, this.tz);
    return ev !== null && this.store.insert(ev);
  }

  /** Streams one gzip archive; throws on a truncated or corrupt file. */
  private async readArchive(name: string): Promise<number> {
    let events = 0;
    await pipeline(
      createReadStream(join(this.dir, name)),
      createGunzip(),
      async (source: AsyncIterable<Buffer>) => {
        const decoder = new StringDecoder('utf8');
        let rest = '';
        for await (const chunk of source) {
          const lines = (rest + decoder.write(chunk)).split('\n');
          rest = lines.pop()!;
          for (const l of lines) if (this.ingestLine(l)) events++;
        }
        rest += decoder.end();
        if (rest && this.ingestLine(rest)) events++;
      },
    );
    return events;
  }

  /**
   * Reads complete lines of an open latest.log from the byte offset `from`. Offsets are bytes
   * (chat is UTF-8): only the part up to the last 0x0A is decoded and consumed.
   */
  private async readTail(
    handle: FileHandle,
    from: number,
  ): Promise<{ offset: number; events: number }> {
    const size = Number((await handle.stat()).size);
    if (size <= from) return { offset: from, events: 0 };
    const buf = Buffer.alloc(size - from);
    let got = 0;
    while (got < buf.length) {
      const { bytesRead } = await handle.read(buf, got, buf.length - got, from + got);
      if (bytesRead === 0) break;
      got += bytesRead;
    }
    const end = buf.subarray(0, got).lastIndexOf(NEWLINE);
    if (end < 0) return { offset: from, events: 0 };
    let events = 0;
    for (const l of buf.subarray(0, end).toString('utf8').split('\n')) {
      if (this.ingestLine(l)) events++;
    }
    return { offset: from + end + 1, events };
  }
}
