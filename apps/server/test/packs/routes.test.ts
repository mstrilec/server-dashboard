import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PacksAllSchema, PackDetailSchema, PacksListSchema } from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PacksService } from '../../src/packs/service.js';
import { buildLoggedInApp, buildTestApp } from '../helpers.js';

const FIXTURES = fileURLToPath(new URL('../fixtures/packs', import.meta.url));
const NOT_FOUND = { error: 'not_found', message: 'Not found' };

let root: string;
let app: FastifyInstance | undefined;

const service = (dir = root) =>
  new PacksService({ dir, current: 'pack-alpha', tz: 'UTC', logger: { warn() {} } });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sd-packs-routes-'));
  await cp(FIXTURES, root, { recursive: true });
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  await rm(root, { recursive: true, force: true });
});

describe('packs routes', () => {
  it('require a session', async () => {
    const packs = service();
    await packs.refresh();
    app = await buildTestApp({ packs });
    for (const url of ['/api/packs', '/api/packs/all', '/api/packs/pack-alpha']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(401);
    }
  });

  it('return data matching the shared schemas', async () => {
    const packs = service();
    await packs.refresh();
    let cookie: string;
    ({ app, cookie } = await buildLoggedInApp({ packs }));
    const get = (url: string) => app!.inject({ method: 'GET', url, headers: { cookie } });

    const list = await get('/api/packs');
    expect(list.statusCode).toBe(200);
    expect(PacksListSchema.safeParse(list.json()).success).toBe(true);
    expect(list.json()).toMatchObject({ status: 'ok', current: 'pack-alpha' });

    const all = await get('/api/packs/all');
    expect(all.statusCode).toBe(200);
    expect(PacksAllSchema.safeParse(all.json()).success).toBe(true);
    expect(all.json()).toMatchObject({ status: 'ok' });

    const detail = await get('/api/packs/pack-beta');
    expect(detail.statusCode).toBe(200);
    expect(PackDetailSchema.safeParse(detail.json()).success).toBe(true);
    expect(detail.json()).toMatchObject({ summary: { id: 'pack-beta' } });
  });

  it('answer 404 for unknown ids and path tricks', async () => {
    const packs = service();
    await packs.refresh();
    let cookie: string;
    ({ app, cookie } = await buildLoggedInApp({ packs }));
    const nope = await app.inject({ method: 'GET', url: '/api/packs/nope', headers: { cookie } });
    expect(nope.statusCode).toBe(404);
    expect(nope.json()).toEqual(NOT_FOUND);
    // Some of these never reach the route (the router answers 404 itself); none may be served.
    for (const url of [
      '/api/packs/..%2F..%2Fetc',
      '/api/packs/..%2Fpack-alpha',
      '/api/packs/%2e%2e',
      '/api/packs/..',
      '/api/packs/.',
      '/api/packs/pack-alpha%2F..%2Fpack-beta',
    ]) {
      const res = await app.inject({ method: 'GET', url, headers: { cookie } });
      expect(res.statusCode, url).toBe(404);
    }
  });

  it('answer 503 for a pack while the first scan runs', async () => {
    let cookie: string;
    ({ app, cookie } = await buildLoggedInApp({ packs: service() }));
    const get = (url: string) => app!.inject({ method: 'GET', url, headers: { cookie } });
    expect((await get('/api/packs')).json()).toEqual({ status: 'scanning' });
    expect((await get('/api/packs/all')).json()).toEqual({ status: 'scanning' });
    const res = await get('/api/packs/pack-alpha');
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'scanning', message: 'Packs are still being scanned' });
  });

  it('report not_configured and 404 for a pack when the dir is missing', async () => {
    const packs = service(join(root, 'missing'));
    await packs.refresh();
    let cookie: string;
    ({ app, cookie } = await buildLoggedInApp({ packs }));
    const get = (url: string) => app!.inject({ method: 'GET', url, headers: { cookie } });
    expect((await get('/api/packs')).json()).toEqual({ status: 'not_configured' });
    expect((await get('/api/packs/all')).json()).toEqual({ status: 'not_configured' });
    expect((await get('/api/packs/pack-alpha')).statusCode).toBe(404);
  });

  it('are not registered without the service', async () => {
    let cookie: string;
    ({ app, cookie } = await buildLoggedInApp());
    const res = await app.inject({ method: 'GET', url: '/api/packs', headers: { cookie } });
    expect(res.statusCode).toBe(404);
  });
});
