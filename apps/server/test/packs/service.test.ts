import { cp, mkdir, mkdtemp, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PacksAllSchema, PackDetailSchema, PacksListSchema, zonedToUtc } from '@sd/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PacksService } from '../../src/packs/service.js';

// Lets a test make `readdir` of the packs dir fail once; everything else passes through.
const failReaddir = vi.hoisted(() => ({ code: null as string | null, dir: '' }));
vi.mock('node:fs/promises', async (orig) => {
  const real = await orig<typeof import('node:fs/promises')>();
  return {
    ...real,
    readdir: ((path: string, ...rest: unknown[]) => {
      if (failReaddir.code && path === failReaddir.dir) {
        const err = Object.assign(new Error('boom'), { code: failReaddir.code });
        failReaddir.code = null;
        return Promise.reject(err);
      }
      return (real.readdir as (...a: unknown[]) => unknown)(path, ...rest);
    }) as typeof real.readdir,
  };
});

const FIXTURES = fileURLToPath(new URL('../fixtures/packs', import.meta.url));
const U1 = '00000000-0000-0000-0000-000000000001';
const U2 = '00000000-0000-0000-0000-000000000002';
const U3 = '00000000-0000-0000-0000-000000000003';
const U4 = '00000000-0000-0000-0000-000000000004';
const HOUR = 3_600_000;
const T0 = 1_790_000_000_000;

let root: string;
let clock: number;
let warn: ReturnType<typeof vi.fn>;

const statsJson = (playTime: number) =>
  JSON.stringify({ stats: { 'minecraft:custom': { 'minecraft:play_time': playTime } } });
const statsFile = (pack: string, uuid: string) =>
  join(root, pack, 'world', 'stats', `${uuid}.json`);

function service(opts: { dir?: string; current?: string | null } = {}): PacksService {
  return new PacksService({
    dir: opts.dir ?? root,
    current: opts.current === undefined ? 'pack-alpha' : opts.current,
    tz: 'UTC',
    logger: { warn },
    now: () => clock,
  });
}

/** Sets the file's mtime to whole seconds, so a later reset reproduces it exactly. */
const touch = (file: string, sec: number) => utimes(file, sec, sec);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sd-packs-'));
  await cp(FIXTURES, root, { recursive: true });
  clock = T0;
  warn = vi.fn();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('PacksService status', () => {
  it('reports scanning before the first refresh', () => {
    const s = service();
    expect(s.list()).toEqual({ status: 'scanning' });
    expect(s.all()).toEqual({ status: 'scanning' });
    expect(s.detail('pack-alpha')).toBeNull();
  });

  it('reports not_configured when the dir does not exist', async () => {
    const s = service({ dir: join(root, 'missing') });
    await s.refresh();
    expect(s.list()).toEqual({ status: 'not_configured' });
    expect(s.all()).toEqual({ status: 'not_configured' });
    expect(s.detail('pack-alpha')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('PacksService scan', () => {
  it('finds both packs, marks the current one and ignores all, dot folders and non-packs', async () => {
    for (const d of ['all', '.hidden']) {
      await mkdir(join(root, d, 'world', 'stats'), { recursive: true });
      await writeFile(join(root, d, 'server.properties'), 'level-name=world\n');
    }
    await mkdir(join(root, 'not-a-pack'));
    const s = service();
    await s.refresh();
    const list = s.list();
    expect(PacksListSchema.safeParse(list).success).toBe(true);
    if (list.status !== 'ok') throw new Error('expected ok');
    expect(list.current).toBe('pack-alpha');
    expect(list.packs.map((p) => p.id)).toEqual(['pack-alpha', 'pack-beta']);
    const alpha = list.packs[0]!;
    expect(alpha).toMatchObject({
      current: true,
      period: { start: zonedToUtc(2026, 10, 26, 0, 0, 'UTC'), end: null },
      loader: { name: 'NeoForge', version: '21.1.259' },
      mods: 2,
      players: 2,
      totalHours: 1.5,
    });
    expect(list.packs[1]).toMatchObject({
      current: false,
      loader: { name: 'Fabric', version: '0.19.2' },
      mods: 0,
      players: 2,
    });
    expect(s.detail('all')).toBeNull();
    expect(s.detail('.hidden')).toBeNull();
    expect(s.detail('not-a-pack')).toBeNull();
  });

  it('gives a detail with players by hours, counted advancements and six awards', async () => {
    const s = service();
    await s.refresh();
    const d = s.detail('pack-alpha');
    expect(PackDetailSchema.safeParse(d).success).toBe(true);
    expect(d!.players.map((p) => [p.name, p.hours, p.advancements])).toEqual([
      ['ded_control', 1, 2],
      ['Steve_01', 0.5, 0],
    ]);
    expect(d!.awards.find((a) => a.kind === 'deaths')).toEqual({
      kind: 'deaths',
      winner: { uuid: U1, name: 'ded_control' },
      value: 3,
    });
    expect(s.detail('pack-beta')!.players.map((p) => p.name)).toEqual(['steve_01', 'Alex']);
  });

  it('skips a player with broken JSON with one warning naming the file', async () => {
    await writeFile(statsFile('pack-alpha', U2), '{"stats": {"minecraft:cus');
    const s = service();
    await s.refresh();
    expect(s.detail('pack-alpha')!.players.map((p) => p.uuid)).toEqual([U1]);
    expect(s.detail('pack-beta')!.players).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatchObject({ file: statsFile('pack-alpha', U2) });
  });

  it('counts 0 advancements when the advancements file is broken', async () => {
    await writeFile(join(root, 'pack-alpha', 'world', 'advancements', `${U1}.json`), '{');
    const s = service();
    await s.refresh();
    expect(s.detail('pack-alpha')!.players[0]).toMatchObject({ uuid: U1, advancements: 0 });
  });

  it('hides players with under a minute of play time', async () => {
    const U5 = '00000000-0000-0000-0000-000000000005';
    const U6 = '00000000-0000-0000-0000-000000000006';
    await writeFile(statsFile('pack-alpha', U5), statsJson(1199));
    await writeFile(statsFile('pack-alpha', U6), statsJson(1200));
    const s = service();
    await s.refresh();
    const uuids = s.detail('pack-alpha')!.players.map((p) => p.uuid);
    expect(uuids).toContain(U6);
    expect(uuids).not.toContain(U5);
    const all = s.all();
    if (all.status !== 'ok') throw new Error('expected ok');
    expect(all.hallOfFame.flatMap((e) => e.uuids)).not.toContain(U5);
  });

  it('clamps negative counters so the output fits the schema', async () => {
    await writeFile(
      statsFile('pack-alpha', U2),
      JSON.stringify({
        stats: {
          'minecraft:custom': { 'minecraft:play_time': 36000, 'minecraft:deaths': -4 },
          'minecraft:mined': { 'minecraft:stone': -10 },
        },
      }),
    );
    const s = service();
    await s.refresh();
    const d = s.detail('pack-alpha');
    expect(PackDetailSchema.safeParse(d).success).toBe(true);
    expect(d!.players[1]).toMatchObject({ uuid: U2, deaths: 0, blocksMined: 0 });
  });

  it('takes the period from stats mtimes when there are no logs', async () => {
    await touch(statsFile('pack-beta', U3), 1_780_000_000);
    await touch(statsFile('pack-beta', U4), 1_781_000_000);
    const s = service();
    await s.refresh();
    expect(s.detail('pack-beta')!.summary.period).toEqual({
      start: 1_780_000_000_000,
      end: 1_781_000_000_000,
    });
  });

  it('gives a pack without logs and stats a null period and lists it last', async () => {
    await mkdir(join(root, 'pack-gamma'));
    await writeFile(join(root, 'pack-gamma', 'server.properties'), 'level-name=world\n');
    await touch(statsFile('pack-beta', U3), 1_780_000_000);
    await touch(statsFile('pack-beta', U4), 1_781_000_000);
    const s = service({ current: null });
    await s.refresh();
    const list = s.list();
    if (list.status !== 'ok') throw new Error('expected ok');
    expect(list.current).toBeNull();
    // pack-alpha ends 2026-10-26 (logs), pack-beta in 2026-06 (mtimes), gamma has no period.
    expect(list.packs.map((p) => [p.id, p.current])).toEqual([
      ['pack-alpha', false],
      ['pack-beta', false],
      ['pack-gamma', false],
    ]);
    expect(list.packs[0]!.period!.end).not.toBeNull();
    expect(list.packs[2]!.period).toBeNull();
  });

  it('merges one player across packs by case-insensitive name in the hall of fame', async () => {
    const s = service();
    await s.refresh();
    const all = s.all();
    expect(PacksAllSchema.safeParse(all).success).toBe(true);
    if (all.status !== 'ok') throw new Error('expected ok');
    expect(all.hallOfFame).toHaveLength(3);
    const steve = all.hallOfFame[0]!;
    expect(steve.name).toBe('steve_01');
    expect([...steve.uuids].sort()).toEqual([U2, U3]);
    expect(steve.hours).toEqual({ 'pack-alpha': 0.5, 'pack-beta': 2 });
    expect(steve.total).toBe(2.5);
    expect(all.hallOfFame.map((e) => e.name)).toEqual(['steve_01', 'ded_control', 'Alex']);
    expect(all.totals).toEqual({ packs: 2, players: 3, hours: 3.6 });
    expect(all.packs.map((p) => p.id)).toEqual(['pack-alpha', 'pack-beta']);
  });

  it('merges by uuid and sums values for the cross-pack awards', async () => {
    // Alex in pack-alpha under the same uuid as in pack-beta, with a different name.
    await writeFile(
      statsFile('pack-alpha', U4),
      JSON.stringify({
        stats: { 'minecraft:custom': { 'minecraft:play_time': 3600, 'minecraft:deaths': 2 } },
      }),
    );
    await writeFile(
      statsFile('pack-beta', U4),
      JSON.stringify({
        stats: { 'minecraft:custom': { 'minecraft:play_time': 7200, 'minecraft:deaths': 2 } },
      }),
    );
    const s = service();
    await s.refresh();
    const all = s.all();
    if (all.status !== 'ok') throw new Error('expected ok');
    const alex = all.hallOfFame.find((e) => e.uuids.includes(U4))!;
    expect(alex.uuids).toEqual([U4]);
    expect(alex.name).toBe('Alex');
    expect(alex.hours).toEqual({ 'pack-alpha': 0.05, 'pack-beta': 0.1 });
    // ded_control has 3 deaths, Alex 2 + 2.
    expect(all.awards.find((a) => a.kind === 'deaths')).toEqual({
      kind: 'deaths',
      winner: { uuid: U4, name: 'Alex' },
      value: 4,
    });
  });
});

describe('PacksService refresh', () => {
  it('rereads the current pack every time but an old pack only when its files change', async () => {
    await touch(statsFile('pack-alpha', U1), 1_780_000_000);
    await touch(statsFile('pack-beta', U3), 1_780_000_000);
    await touch(statsFile('pack-beta', U4), 1_780_000_000);
    await touch(join(root, 'pack-beta', 'world', 'advancements', `${U3}.json`), 1_780_000_000);
    const s = service();
    await s.refresh();

    // Same mtimes, new content.
    await writeFile(statsFile('pack-alpha', U1), statsJson(144_000));
    await touch(statsFile('pack-alpha', U1), 1_780_000_000);
    await writeFile(statsFile('pack-beta', U3), statsJson(288_000));
    await touch(statsFile('pack-beta', U3), 1_780_000_000);
    await s.refresh();
    expect(s.detail('pack-alpha')!.players[0]).toMatchObject({ uuid: U1, hours: 2 });
    expect(s.detail('pack-beta')!.players[0]).toMatchObject({ uuid: U3, hours: 2 });

    // A newer mtime in the old pack's stats: reread.
    await touch(statsFile('pack-beta', U3), 1_780_000_100);
    await s.refresh();
    expect(s.detail('pack-beta')!.players[0]).toMatchObject({ uuid: U3, hours: 4 });
  });

  it('rereads an old pack when a stats file is added', async () => {
    const s = service();
    await s.refresh();
    const U5 = '00000000-0000-0000-0000-000000000005';
    await writeFile(statsFile('pack-beta', U5), statsJson(72_000));
    await touch(statsFile('pack-beta', U5), 1_000_000_000);
    await s.refresh();
    expect(s.detail('pack-beta')!.players.map((p) => p.uuid)).toContain(U5);
  });

  it('sums world file sizes without following symlinks', async () => {
    const world = join(root, 'pack-alpha', 'world');
    await mkdir(join(world, 'region'));
    await writeFile(join(world, 'region', 'r.0.0.mca'), Buffer.alloc(1000));
    await mkdir(join(root, '.outside'));
    await writeFile(join(root, '.outside', 'big.bin'), Buffer.alloc(5000));
    await symlink(join(root, '.outside'), join(world, 'link'), 'junction');
    let expected = 1000;
    for (const f of [
      join(world, 'advancements', `${U1}.json`),
      statsFile('pack-alpha', U1),
      statsFile('pack-alpha', U2),
    ])
      expected += (await stat(f)).size;

    const s = service();
    await s.refresh();
    expect(s.detail('pack-alpha')!.summary.worldBytes).toBe(expected);
  });

  it('recomputes the current world size hourly and an old one only once', async () => {
    const s = service();
    await s.refresh();
    const before = (id: string) => s.detail(id)!.summary.worldBytes!;
    const alpha0 = before('pack-alpha');
    const beta0 = before('pack-beta');
    await writeFile(join(root, 'pack-alpha', 'world', 'level.dat'), Buffer.alloc(100));
    await writeFile(join(root, 'pack-beta', 'world', 'level.dat'), Buffer.alloc(100));
    await touch(statsFile('pack-beta', U3), 2_000_000_000); // forces a reread of pack-beta

    clock = T0 + 10 * 60_000;
    await s.refresh();
    expect(before('pack-alpha')).toBe(alpha0);

    clock = T0 + HOUR;
    await s.refresh();
    expect(before('pack-alpha')).toBe(alpha0 + 100);
    expect(before('pack-beta')).toBe(beta0);
  });

  it('start() scans in the background and stop() clears the timer', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const s = service();
      const refresh = vi.spyOn(s, 'refresh');
      s.start();
      expect(refresh).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(600_000);
      expect(refresh).toHaveBeenCalledTimes(2);
      s.stop();
      vi.advanceTimersByTime(600_000);
      expect(refresh).toHaveBeenCalledTimes(2);
      await refresh.mock.results[0]!.value;
      await refresh.mock.results[1]!.value;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('PacksService robustness and period end', () => {
  const lastLog = (pack: string) => join(root, pack, 'logs', 'latest.log');

  it('extends the end of a non-current pack to the mtime of latest.log', async () => {
    const latest = Date.UTC(2026, 11, 20, 12, 0, 0) / 1000;
    await writeFile(lastLog('pack-alpha'), 'never read');
    await utimes(lastLog('pack-alpha'), latest, latest);
    const s = service({ current: 'pack-beta' });
    await s.refresh();
    const p = s.detail('pack-alpha')!.summary.period!;
    expect(p.start).toBe(Date.UTC(2026, 9, 26));
    expect(p.end).toBe(latest * 1000);
  });

  it('keeps the end of the last dated log when latest.log is older or absent', async () => {
    const endOfDay = Date.UTC(2026, 9, 27) - 1;
    const s = service({ current: 'pack-beta' });
    await s.refresh();
    expect(s.detail('pack-alpha')!.summary.period!.end).toBe(endOfDay);
    await writeFile(lastLog('pack-alpha'), '');
    await utimes(lastLog('pack-alpha'), 1_000_000_000, 1_000_000_000);
    await s.refresh();
    expect(s.detail('pack-alpha')!.summary.period!.end).toBe(endOfDay);
  });

  it('keeps end null for the current pack even with latest.log', async () => {
    await writeFile(lastLog('pack-alpha'), '');
    const s = service();
    await s.refresh();
    expect(s.detail('pack-alpha')!.summary.period!.end).toBeNull();
  });

  it('keeps the previous data on a transient error reading the packs dir', async () => {
    const s = service();
    await s.refresh();
    const before = s.list();
    failReaddir.dir = root;
    failReaddir.code = 'EACCES';
    await s.refresh();
    expect(s.list()).toEqual(before);
    expect(warn).toHaveBeenCalledTimes(1);
    await s.refresh();
    expect(s.list()).toEqual(before);
  });

  it('reports not_configured on a transient error when nothing was loaded yet', async () => {
    const s = service();
    failReaddir.dir = root;
    failReaddir.code = 'EIO';
    await s.refresh();
    expect(s.list()).toEqual({ status: 'not_configured' });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('turns ENOENT after a good scan into not_configured, without a warning', async () => {
    const s = service();
    await s.refresh();
    failReaddir.dir = root;
    failReaddir.code = 'ENOENT';
    await s.refresh();
    expect(s.list()).toEqual({ status: 'not_configured' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns once per scan when MC_PACK matches no folder', async () => {
    const s = service({ current: 'pack-missing' });
    await s.refresh();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![1]).toBe('MC_PACK "pack-missing" not found in PACKS_DIR');
    const list = s.list();
    if (list.status !== 'ok') throw new Error('expected ok');
    expect(list.current).toBeNull();
    await s.refresh();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('does not warn about MC_PACK when it exists or is unset', async () => {
    await service().refresh();
    await service({ current: null }).refresh();
    expect(warn).not.toHaveBeenCalled();
  });

  it('handles a pack folder named like an Object.prototype member', async () => {
    await cp(join(root, 'pack-beta'), join(root, 'constructor'), { recursive: true });
    const s = service();
    await s.refresh();
    const all = s.all();
    if (all.status !== 'ok') throw new Error('expected ok');
    expect(PacksAllSchema.safeParse(all).success).toBe(true);
    const e = all.hallOfFame.find((x) => x.hours['constructor'] !== undefined)!;
    expect(Object.hasOwn(e.hours, 'constructor')).toBe(true);
    expect(e.hours['constructor']).toBeGreaterThan(0);
    expect(e.hours['pack-beta']).toBeGreaterThan(0);
  });
});
