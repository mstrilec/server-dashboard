import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { MetricsHistory } from '../../src/metrics/history.js';
import { MetricsSampler } from '../../src/metrics/sampler.js';
import { buildLoggedInApp, buildTestApp } from '../helpers.js';
import type { MetricsSource } from '../../src/metrics/collector.js';

const src = {} as MetricsSource;
let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /api/metrics/history', () => {
  it('requires a session', async () => {
    const history = new MetricsHistory(':memory:');
    app = await buildTestApp({ metrics: { sampler: new MetricsSampler(src, history), history } });
    const res = await app.inject({ method: 'GET', url: '/api/metrics/history' });
    expect(res.statusCode).toBe(401);
    history.close();
  });

  it('returns the last 24h of points', async () => {
    const history = new MetricsHistory(':memory:');
    const now = Date.now();
    history.record({
      at: now - 25 * 3600_000,
      cpu: 1,
      memUsedBytes: 1,
      tempC: null,
      rxBps: 0,
      txBps: 0,
    });
    history.record({ at: now - 1000, cpu: 2, memUsedBytes: 1, tempC: 33, rxBps: 0, txBps: 0 });
    const logged = await buildLoggedInApp({
      metrics: { sampler: new MetricsSampler(src, history), history },
    });
    app = logged.app;
    const res = await app.inject({
      method: 'GET',
      url: '/api/metrics/history',
      headers: { cookie: logged.cookie },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ cpu: number }[]>();
    expect(body.map((p) => p.cpu)).toEqual([2]);
    history.close();
  });
});
