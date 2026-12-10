import { mkdtemp, rm, writeFile, utimes } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { SmartReportSchema } from '@sd/shared';
import { SmartService, healthOf, parseSmart } from '../../src/disk/smart.js';
import { buildLoggedInApp, buildTestApp } from '../helpers.js';

const RAW = readFileSync(new URL('../fixtures/smartctl-nvme.json', import.meta.url), 'utf8');
const CHECKED_AT = 1_781_000_000_000;
const HOUR = 3600_000;

/** The fixture with some nvme_smart_health_information_log fields replaced. */
function withLog(over: Record<string, number>): string {
  const json = JSON.parse(RAW) as { nvme_smart_health_information_log: Record<string, number> };
  Object.assign(json.nvme_smart_health_information_log, over);
  return JSON.stringify(json);
}

describe('parseSmart', () => {
  it('reads the healthy fixture', () => {
    expect(parseSmart(RAW, 0, CHECKED_AT + HOUR)).toEqual({
      configured: true,
      readable: true,
      stale: false,
      checkedAt: CHECKED_AT,
      model: 'KINGSTON OM8SGP4256K2-C00',
      firmware: 'SDW03104',
      wearPercent: 3,
      powerOnHours: 4120,
      temperatureC: 34,
      availableSpare: 100,
      spareThreshold: 10,
      mediaErrors: 0,
      criticalWarning: 0,
      unsafeShutdowns: 12,
      writtenBytes: 10_240_000_000_000,
      health: 'good',
    });
  });

  it('flags a report older than 3 hours as stale', () => {
    const r = parseSmart(RAW, 0, CHECKED_AT + 4 * HOUR);
    expect(r).toMatchObject({ readable: true, stale: true });
  });

  it('falls back to the file mtime without local_time', () => {
    const json = JSON.parse(RAW) as Record<string, unknown>;
    delete json.local_time;
    expect(parseSmart(JSON.stringify(json), 5_000, 6_000)).toMatchObject({ checkedAt: 5_000 });
  });

  it('gives temperatureC null when the log has no temperature', () => {
    const json = JSON.parse(RAW) as { nvme_smart_health_information_log: Record<string, number> };
    delete json.nvme_smart_health_information_log.temperature;
    expect(parseSmart(JSON.stringify(json), 0, CHECKED_AT)).toMatchObject({
      temperatureC: null,
    });
  });

  it('warns at 85 % wear', () => {
    expect(parseSmart(withLog({ percentage_used: 85 }), 0, CHECKED_AT)).toMatchObject({
      health: 'warn',
    });
  });

  it('is bad on a critical warning', () => {
    expect(parseSmart(withLog({ critical_warning: 4 }), 0, CHECKED_AT)).toMatchObject({
      health: 'bad',
    });
  });

  it('is bad when the spare reaches its threshold', () => {
    expect(parseSmart(withLog({ available_spare: 10 }), 0, CHECKED_AT)).toMatchObject({
      health: 'bad',
    });
  });

  it('warns on media errors', () => {
    expect(parseSmart(withLog({ media_errors: 2 }), 0, CHECKED_AT)).toMatchObject({
      health: 'warn',
    });
  });

  it('says «не читається» for a truncated file', () => {
    const expected = { configured: true, readable: false, error: 'звіт не читається' };
    expect(parseSmart(RAW.slice(0, 200), 0, CHECKED_AT)).toEqual(expected);
    expect(parseSmart('', 0, CHECKED_AT)).toEqual(expected);
  });

  it('says «не читається» for JSON without the NVMe section', () => {
    expect(parseSmart('{"json_format_version":[1,0]}', 0, CHECKED_AT)).toMatchObject({
      readable: false,
    });
    expect(parseSmart('[]', 0, CHECKED_AT)).toMatchObject({ readable: false });
  });

  it('says «не читається» when a required counter is missing', () => {
    const json = JSON.parse(RAW) as { nvme_smart_health_information_log: Record<string, number> };
    delete json.nvme_smart_health_information_log.percentage_used;
    expect(parseSmart(JSON.stringify(json), 0, CHECKED_AT)).toMatchObject({ readable: false });
  });
});

describe('healthOf', () => {
  const base = {
    configured: true,
    readable: true,
    stale: false,
    checkedAt: 0,
    model: 'm',
    firmware: 'f',
    wearPercent: 3,
    powerOnHours: 1,
    temperatureC: null,
    availableSpare: 100,
    spareThreshold: 10,
    mediaErrors: 0,
    criticalWarning: 0,
    unsafeShutdowns: 0,
    writtenBytes: 0,
  } as const;

  it('warns when the spare is within 10 points of its threshold', () => {
    expect(healthOf({ ...base, availableSpare: 19 })).toBe('warn');
    expect(healthOf({ ...base, availableSpare: 20 })).toBe('good');
  });

  it('warns from 80 % wear', () => {
    expect(healthOf({ ...base, wearPercent: 79 })).toBe('good');
    expect(healthOf({ ...base, wearPercent: 80 })).toBe('warn');
  });
});

describe('SmartService', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('is not configured when the file does not exist', async () => {
    dir = await mkdtemp(join(tmpdir(), 'smart-'));
    const svc = new SmartService(join(dir, 'nvme0.json'));
    await svc.refresh();
    expect(svc.report()).toEqual({ configured: false });
  });

  it('reads the file and keeps stale up to date between reads', async () => {
    dir = await mkdtemp(join(tmpdir(), 'smart-'));
    const path = join(dir, 'nvme0.json');
    await writeFile(path, RAW);
    await utimes(path, new Date(CHECKED_AT), new Date(CHECKED_AT));
    let now = CHECKED_AT + HOUR;
    const svc = new SmartService(path, { now: () => now });
    await svc.refresh();
    expect(svc.report()).toMatchObject({ readable: true, stale: false, health: 'good' });
    now = CHECKED_AT + 4 * HOUR;
    expect(svc.report()).toMatchObject({ stale: true });
  });

  it('survives a half-written file and recovers on the next read', async () => {
    dir = await mkdtemp(join(tmpdir(), 'smart-'));
    const path = join(dir, 'nvme0.json');
    await writeFile(path, RAW.slice(0, 300));
    const svc = new SmartService(path, { now: () => CHECKED_AT });
    await svc.refresh();
    expect(svc.report()).toMatchObject({ configured: true, readable: false });
    await writeFile(path, RAW);
    await svc.refresh();
    expect(svc.report()).toMatchObject({ readable: true });
  });

  it('reports a read error other than ENOENT as unreadable', async () => {
    dir = await mkdtemp(join(tmpdir(), 'smart-'));
    // A directory in place of the file: readFile fails with EISDIR.
    const svc = new SmartService(dir);
    await svc.refresh();
    expect(svc.report()).toEqual({
      configured: true,
      readable: false,
      error: 'звіт не читається',
    });
  });

  it('start() reads right away and stop() halts the timer', async () => {
    dir = await mkdtemp(join(tmpdir(), 'smart-'));
    const path = join(dir, 'nvme0.json');
    await writeFile(path, RAW);
    const svc = new SmartService(path, { now: () => CHECKED_AT, intervalMs: 10 });
    svc.start();
    await expect.poll(() => svc.report().configured).toBe(true);
    svc.stop();
  });
});

describe('GET /api/disk/smart', () => {
  const apps: FastifyInstance[] = [];
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()));
  });

  const fake = { report: () => parseSmart(RAW, 0, CHECKED_AT) };

  it('requires a session', async () => {
    const app = await buildTestApp({ smart: fake as unknown as SmartService });
    apps.push(app);
    expect((await app.inject({ method: 'GET', url: '/api/disk/smart' })).statusCode).toBe(401);
  });

  it('returns the report for a logged-in user', async () => {
    const { app, cookie } = await buildLoggedInApp({ smart: fake as unknown as SmartService });
    apps.push(app);
    const res = await app.inject({ method: 'GET', url: '/api/disk/smart', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(SmartReportSchema.parse(res.json())).toMatchObject({ health: 'good', wearPercent: 3 });
  });
});
