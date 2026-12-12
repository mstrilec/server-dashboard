import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
  appendFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogIngestor } from '../../src/history/ingest.js';
import { HistoryStore } from '../../src/history/store.js';

const TZ = 'UTC';
const DAY = 24 * 3600_000;

function line(time: string, msg: string, date = '10Dec2026'): string {
  return `[${date} ${time}.000] [Server thread/INFO] [net.minecraft.server.MinecraftServer/]: ${msg}`;
}
const join1 = (t: string, d?: string) => line(t, 'ded_control joined the game', d);
const leave1 = (t: string, d?: string) => line(t, 'ded_control left the game', d);
const chat = (t: string, who: string, text: string, d?: string) => line(t, `<${who}> ${text}`, d);

let dir: string;
let store: HistoryStore;
const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };

function gz(name: string, lines: string[], mtime?: number): void {
  const p = join(dir, name);
  writeFileSync(p, gzipSync(lines.join('\n') + '\n'));
  if (mtime !== undefined) utimesSync(p, mtime / 1000, mtime / 1000);
}
function latest(...lines: string[]): void {
  writeFileSync(join(dir, 'latest.log'), lines.map((l) => l + '\n').join(''));
}
function make(): LogIngestor {
  return new LogIngestor({ dir, store, tz: TZ, pollMs: 20, logger });
}
function kinds(): string[] {
  const all = [
    ...store.events(null, 100).map((e) => ({ at: e.at, label: `${e.kind}:${e.player}` })),
    ...store.chat({ limit: 100 }).map((e) => ({ at: e.at, label: `chat:${e.player}` })),
  ];
  return all.sort((a, b) => a.at - b.at).map((e) => e.label);
}
function count(): number {
  return store.events(null, 1000).length + store.chat({ limit: 1000 }).length;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ingest-'));
  store = new HistoryStore(':memory:', TZ, () => false);
  vi.clearAllMocks();
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('LogIngestor backfill', () => {
  it('reads archives then latest.log in order, ignores debug archives, is idempotent', async () => {
    gz('2026-12-09-2.log.gz', [join1('11:00:00', '09Dec2026')]);
    gz('2026-12-09-1.log.gz', [chat('09:00:00', 'Alex', 'привіт', '09Dec2026')]);
    gz('2026-12-10-1.log.gz', [leave1('08:00:00')]);
    gz('debug-1.log.gz', [join1('07:00:00')]);
    latest(chat('12:00:00', 'Steve_01', 'hello'));
    const ing = make();
    expect(await ing.backfill()).toEqual({ files: 4, events: 4 });
    expect(kinds()).toEqual([
      'chat:Alex',
      'join:ded_control',
      'leave:ded_control',
      'chat:Steve_01',
    ]);
    expect(logger.info).toHaveBeenCalledWith({ files: 4, events: 4 }, expect.any(String));
    expect(await ing.backfill()).toEqual({ files: 0, events: 0 });
    expect(count()).toBe(4);
  });

  it('skips a corrupt archive with a warning and still marks backfilled', async () => {
    writeFileSync(join(dir, '2026-12-09-1.log.gz'), Buffer.from('not gzip at all'));
    gz('2026-12-09-2.log.gz', [join1('11:00:00', '09Dec2026')]);
    latest();
    await make().backfill();
    expect(count()).toBe(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ file: '2026-12-09-1.log.gz' }),
      expect.any(String),
    );
    expect(store.isBackfilled()).toBe(true);
  });

  it('survives a missing logs dir and backfills once it appears', async () => {
    rmSync(dir, { recursive: true, force: true });
    const ing = make();
    expect(await ing.backfill()).toEqual({ files: 0, events: 0 });
    await ing.poll();
    await ing.poll();
    expect(logger.debug).toHaveBeenCalledTimes(1);
    expect(store.isBackfilled()).toBe(false);
    mkdirSync(dir);
    gz('2026-12-09-1.log.gz', [join1('11:00:00', '09Dec2026')]);
    latest(leave1('12:00:00', '09Dec2026'));
    await ing.poll();
    expect(store.isBackfilled()).toBe(true);
    expect(kinds()).toEqual(['join:ded_control', 'leave:ded_control']);
  });

  it('a failed backfill does not stop ingestion: start() keeps polling and retries it', async () => {
    latest(join1('10:00:00'));
    const real = store.markBackfilled.bind(store);
    let fail = true;
    vi.spyOn(store, 'markBackfilled').mockImplementation(() => {
      if (fail) throw new Error('SQLITE_BUSY');
      real();
    });
    const ing = make();
    await ing.start();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      expect.stringContaining('backfill'),
    );
    expect(store.isBackfilled()).toBe(false);
    fail = false;
    await vi.waitFor(() => expect(store.isBackfilled()).toBe(true));
    appendFileSync(join(dir, 'latest.log'), leave1('10:30:00') + '\n');
    await vi.waitFor(() => expect(count()).toBe(2));
    ing.stop();
  });
});

describe('LogIngestor polling', () => {
  it('does not consume a partial last line until it is completed', async () => {
    latest(join1('10:00:00'));
    const ing = make();
    await ing.backfill();
    expect(count()).toBe(1);
    appendFileSync(join(dir, 'latest.log'), leave1('10:30:00'));
    await ing.poll();
    expect(count()).toBe(1);
    appendFileSync(join(dir, 'latest.log'), '\n');
    await ing.poll();
    expect(count()).toBe(2);
  });

  it('keeps byte offsets right with Cyrillic chat followed by a partial line', async () => {
    latest(chat('10:00:00', 'Alex', 'привіт усім, це довге повідомлення'));
    const ing = make();
    await ing.backfill();
    const partial = chat('10:01:00', 'Steve_01', 'щось');
    appendFileSync(join(dir, 'latest.log'), partial);
    await ing.poll();
    expect(count()).toBe(1);
    appendFileSync(join(dir, 'latest.log'), '\n' + chat('10:02:00', 'Alex', 'ще один') + '\n');
    await ing.poll();
    expect(count()).toBe(3);
    expect(store.chat({ player: 'Steve_01', limit: 5 })[0]?.text).toBe('щось');
  });

  it('handles rotation without losses or duplicates', async () => {
    const a = join1('10:00:00');
    const b = chat('10:05:00', 'Alex', 'hi');
    const c = leave1('23:59:00');
    latest(a, b);
    const ing = make();
    await ing.backfill();
    expect(count()).toBe(2);
    // third line is written, then the server rotates before we poll again
    appendFileSync(join(dir, 'latest.log'), c + '\n');
    gz('2026-12-11-1.log.gz', [a, b, c]);
    renameSync(join(dir, 'latest.log'), join(dir, 'old.txt')); // keep the old inode alive
    latest(join1('00:06:00', '11Dec2026'));
    await ing.poll();
    expect(count()).toBe(4);
    await ing.poll();
    expect(count()).toBe(4);
    // tailing continues in the new file
    appendFileSync(join(dir, 'latest.log'), leave1('00:10:00', '11Dec2026') + '\n');
    await ing.poll();
    expect(count()).toBe(5);
  });

  it('waits for a rotated archive that is not there yet instead of losing the old tail', async () => {
    const a = join1('10:00:00');
    const b = chat('10:05:00', 'Alex', 'hi');
    const c = leave1('23:59:00');
    latest(a, b);
    const ing = make();
    await ing.backfill();
    appendFileSync(join(dir, 'latest.log'), c + '\n');
    // log4j2 renames latest.log first and gzips it in the background
    renameSync(join(dir, 'latest.log'), join(dir, '2026-12-10-1.log'));
    latest(join1('00:06:00', '11Dec2026'));
    const before = store.getIngest();
    await ing.poll();
    expect(count()).toBe(2);
    expect(store.getIngest()).toEqual(before); // nothing consumed yet
    gz('2026-12-10-1.log.gz', [a, b, c]);
    rmSync(join(dir, '2026-12-10-1.log'));
    await ing.poll();
    expect(kinds()).toEqual([
      'join:ded_control',
      'chat:Alex',
      'leave:ded_control',
      'join:ded_control',
    ]);
  });

  it('gives up waiting for the archive after 3 polls, then catches up when it appears', async () => {
    latest(join1('10:00:00'));
    const ing = make();
    await ing.backfill();
    appendFileSync(join(dir, 'latest.log'), leave1('11:00:00') + '\n');
    renameSync(join(dir, 'latest.log'), join(dir, 'old.txt'));
    latest(chat('00:06:00', 'Alex', 'new', '11Dec2026'));
    await ing.poll();
    await ing.poll();
    expect(count()).toBe(1);
    await ing.poll(); // third attempt: go on with the new file
    expect(count()).toBe(2);
    gz('2026-12-10-1.log.gz', [join1('10:00:00'), leave1('11:00:00')], Date.now() + 1000);
    await ing.poll(); // an archive newer than the last poll is a rotation: re-read it
    expect(count()).toBe(3);
  });

  it('detects a rotation by an archive newer than the last poll when the inode is reused', async () => {
    latest(join1('10:00:00'));
    const ing = make();
    await ing.backfill();
    const st = store.getIngest()!;
    store.setIngest({ ...st, polledAt: Date.now() - 5000 });
    appendFileSync(join(dir, 'latest.log'), leave1('11:00:00') + '\n');
    gz('2026-12-10-1.log.gz', [join1('10:00:00'), leave1('11:00:00')]);
    // same file truncated and rewritten in place, longer than the old offset
    writeFileSync(
      join(dir, 'latest.log'),
      [
        chat('00:06:00', 'Alex', 'a long enough message to pass the old offset', '11Dec2026'),
        chat('00:07:00', 'Steve_01', 'and one more line after it', '11Dec2026'),
      ].join('\n') + '\n',
    );
    await ing.poll();
    expect(String(store.getIngest()!.inode)).toBe(String(st.inode));
    expect(kinds()).toEqual([
      'join:ded_control',
      'leave:ded_control',
      'chat:Alex',
      'chat:Steve_01',
    ]);
  });

  it('catches up archives from several rotations missed while down', async () => {
    latest(join1('10:00:00'));
    const ing = make();
    await ing.backfill();
    const st = store.getIngest()!;
    store.setIngest({ ...st, polledAt: Date.now() - DAY });
    gz('2026-12-10-1.log.gz', [join1('10:00:00'), leave1('11:00:00')], Date.now() - 3600_000);
    gz('2026-12-11-1.log.gz', [chat('01:00:00', 'Steve_01', 'night', '11Dec2026')], Date.now());
    renameSync(join(dir, 'latest.log'), join(dir, 'old.txt'));
    latest(join1('02:00:00', '11Dec2026'));
    await ing.poll();
    expect(count()).toBe(4);
    expect(kinds()).toEqual([
      'join:ded_control',
      'leave:ded_control',
      'chat:Steve_01',
      'join:ded_control',
    ]);
  });

  it('with no saved poll time re-reads only the newest archive', async () => {
    latest(join1('10:00:00'));
    const ing = make();
    await ing.backfill();
    store.setIngest({ ...store.getIngest()!, polledAt: undefined });
    gz('2026-12-09-1.log.gz', [chat('01:00:00', 'Alex', 'old', '09Dec2026')], Date.now());
    gz('2026-12-10-1.log.gz', [join1('10:00:00'), leave1('11:00:00')], Date.now());
    renameSync(join(dir, 'latest.log'), join(dir, 'old.txt'));
    latest();
    await ing.poll();
    expect(count()).toBe(2); // join (already known) + leave; the older archive is not touched
  });

  it('retries a rotation whose archive is still being written', async () => {
    latest(join1('10:00:00'));
    const ing = make();
    await ing.backfill();
    writeFileSync(
      join(dir, '2026-12-11-1.log.gz'),
      gzipSync(join1('10:00:00') + '\n').subarray(0, 10),
    );
    renameSync(join(dir, 'latest.log'), join(dir, 'old.txt'));
    latest(chat('00:06:00', 'Alex', 'new', '11Dec2026'));
    await ing.poll();
    expect(count()).toBe(1); // state not advanced
    gz('2026-12-11-1.log.gz', [join1('10:00:00'), leave1('23:00:00')]);
    await ing.poll();
    expect(count()).toBe(3);
  });

  it('start() polls until stop() and then does nothing', async () => {
    latest(join1('10:00:00'));
    const ing = make();
    await ing.start();
    appendFileSync(join(dir, 'latest.log'), leave1('10:30:00') + '\n');
    await vi.waitFor(() => expect(count()).toBe(2));
    ing.stop();
    appendFileSync(join(dir, 'latest.log'), chat('10:40:00', 'Alex', 'x') + '\n');
    await new Promise((r) => setTimeout(r, 80));
    expect(count()).toBe(2);
  });
});
