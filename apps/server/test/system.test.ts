import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { SystemInfoSchema } from '@sd/shared';
import { loadConfig } from '../src/config.js';
import { cachedSystemInfo, readSystemInfo, type SystemInfoDeps } from '../src/system/info.js';
import { TEST_SECRET_HEX, buildLoggedInApp, buildTestApp } from './helpers.js';

const deps = (over: Partial<SystemInfoDeps> = {}): SystemInfoDeps => ({
  readFile: async () => '6.8.0-155-generic\n',
  dockerVersion: async () => '29.10.1',
  hostname: () => 'strlts-server',
  timezone: 'Europe/Kyiv',
  ...over,
});

describe('readSystemInfo', () => {
  it('collects hostname, kernel, docker version and timezone', async () => {
    expect(await readSystemInfo(deps())).toEqual({
      hostname: 'strlts-server',
      user: 'maksym',
      kernel: '6.8.0-155-generic',
      dockerVersion: '29.10.1',
      timezone: 'Europe/Kyiv',
    });
  });

  it('gives kernel null when the file cannot be read', async () => {
    const info = await readSystemInfo(
      deps({
        readFile: async () => {
          throw new Error('ENOENT');
        },
      }),
    );
    expect(info.kernel).toBeNull();
    expect(info.dockerVersion).toBe('29.10.1');
  });

  it('gives dockerVersion null when docker fails', async () => {
    const info = await readSystemInfo(
      deps({
        dockerVersion: async () => {
          throw new Error('proxy down');
        },
      }),
    );
    expect(info.dockerVersion).toBeNull();
    expect(info.kernel).toBe('6.8.0-155-generic');
  });
});

describe('cachedSystemInfo', () => {
  it('reads once within 10 minutes and again after', async () => {
    let calls = 0;
    let t = 0;
    const get = cachedSystemInfo(
      deps({
        dockerVersion: async () => {
          calls++;
          return '29.10.1';
        },
      }),
      () => t,
    );
    await get();
    t = 9 * 60_000;
    await get();
    expect(calls).toBe(1);
    t = 10 * 60_000;
    await get();
    expect(calls).toBe(2);
  });
});

describe('GET /api/system', () => {
  const apps: FastifyInstance[] = [];
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()));
  });

  it('requires a session', async () => {
    const app = await buildTestApp({ systemInfo: async () => readSystemInfo(deps()) });
    apps.push(app);
    expect((await app.inject({ method: 'GET', url: '/api/system' })).statusCode).toBe(401);
  });

  it('returns system info for a logged-in user', async () => {
    const { app, cookie } = await buildLoggedInApp({
      systemInfo: async () => readSystemInfo(deps()),
    });
    apps.push(app);
    const res = await app.inject({ method: 'GET', url: '/api/system', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(SystemInfoSchema.parse(res.json())).toMatchObject({
      kernel: '6.8.0-155-generic',
      dockerVersion: '29.10.1',
    });
  });
});

describe('loadConfig system fields', () => {
  const valid = {
    DASHBOARD_PASSWORD_HASH: '$argon2id$x',
    SESSION_SECRET: TEST_SECRET_HEX,
    DASHBOARD_ORIGINS: 'http://a.test',
    RCON_PASSWORD: 'secret',
  };

  it('defaults timezone, mcLogTz and smartPath', () => {
    expect(loadConfig(valid)).toMatchObject({
      timezone: 'Europe/Kyiv',
      mcLogTz: 'UTC',
      smartPath: '/smart/nvme0.json',
    });
  });

  it('reads overrides', () => {
    expect(
      loadConfig({ ...valid, TIMEZONE: 'UTC', MC_LOG_TZ: 'Europe/Kyiv', SMART_PATH: '/x.json' }),
    ).toMatchObject({ timezone: 'UTC', mcLogTz: 'Europe/Kyiv', smartPath: '/x.json' });
  });

  it('defaults PACKS_DIR to /packs and reads an empty MC_PACK as null', () => {
    expect(loadConfig(valid)).toMatchObject({ packsDir: '/packs', mcPack: null });
    expect(loadConfig({ ...valid, MC_PACK: '' })).toMatchObject({ mcPack: null });
    expect(loadConfig({ ...valid, PACKS_DIR: '/p', MC_PACK: 'pack-alpha' })).toMatchObject({
      packsDir: '/p',
      mcPack: 'pack-alpha',
    });
  });

  it('rejects an unknown time zone in TIMEZONE or MC_LOG_TZ with a clear message', () => {
    expect(() => loadConfig({ ...valid, TIMEZONE: 'Europe/Kiev2' })).toThrow(
      /TIMEZONE: unknown time zone "Europe\/Kiev2"/,
    );
    expect(() => loadConfig({ ...valid, MC_LOG_TZ: 'UTC+2' })).toThrow(/MC_LOG_TZ: unknown/);
    expect(() => loadConfig({ ...valid, MC_LOG_TZ: 'UTC+2' })).not.toThrow(/TIMEZONE/);
  });
});
