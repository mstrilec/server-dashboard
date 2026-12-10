import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContainerHistory } from '../../src/docker/container-history.js';
import type { DockerLike } from '../../src/docker/client.js';
import { ContainerService } from '../../src/docker/containers.js';
import { buildLoggedInApp, buildTestApp, TEST_ORIGIN } from '../helpers.js';

const row = (key: string, cpu: number | null) => ({
  key,
  label: key.split('/').pop()!,
  cpu,
  memBytes: 100,
  rxBps: null,
  txBps: 5,
});

describe('ContainerHistory', () => {
  let dir: string;
  let history: ContainerHistory;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ch-'));
    history = new ContainerHistory(join(dir, 'metrics.db'));
  });
  afterEach(() => {
    history.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns one series per key, keys sorted, points oldest first', () => {
    history.record(2000, [row('b/web', 2), row('a/db', 3)]);
    history.record(1000, [row('b/web', 1)]);
    const series = history.since(0);
    expect(series.map((s) => s.key)).toEqual(['a/db', 'b/web']);
    expect(series[1]).toEqual({
      key: 'b/web',
      label: 'web',
      points: [
        { at: 1000, cpu: 1, memBytes: 100, rxBps: null, txBps: 5 },
        { at: 2000, cpu: 2, memBytes: 100, rxBps: null, txBps: 5 },
      ],
    });
    expect(history.since(1500)[1]?.points).toHaveLength(1);
  });

  it('prune removes rows older than the cutoff', () => {
    const now = 10 * 86_400_000;
    history.record(now - 25 * 3_600_000, [row('a/db', 1)]);
    history.record(now - 1000, [row('a/db', 2)]);
    history.prune(now - 24 * 3_600_000);
    expect(history.since(0)[0]?.points.map((p) => p.cpu)).toEqual([2]);
  });
});

describe('ContainerService load tracking', () => {
  let dir: string;
  let history: ContainerHistory;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000_000_000);
    dir = mkdtempSync(join(tmpdir(), 'ch-'));
    history = new ContainerHistory(join(dir, 'metrics.db'));
  });
  afterEach(() => {
    vi.useRealTimers();
    history.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function fakeDocker(stats: () => unknown, state = 'running'): DockerLike {
    return {
      listContainers: async () => [
        {
          Id: 'a'.repeat(64),
          Names: ['/pd-web-1'],
          State: state,
          Status: 'Up',
          Labels: {
            'com.docker.compose.project': 'pd',
            'com.docker.compose.service': 'web',
          },
        },
      ],
      getContainer: () => ({
        inspect: async () => ({}),
        start: async () => undefined,
        stop: async () => undefined,
        restart: async () => undefined,
        stats: async () => stats() as never,
      }),
      getEvents: async () => new (await import('node:events')).EventEmitter() as never,
    };
  }

  const cpuSample = (pct: number) => ({
    cpu_stats: { cpu_usage: { total_usage: pct * 1e7 }, system_cpu_usage: 1e9, online_cpus: 1 },
    precpu_stats: { cpu_usage: { total_usage: 0 }, system_cpu_usage: 0 },
    memory_stats: { usage: 1000 },
  });

  it('averages six 10s samples into one minute row and prunes', async () => {
    const cpus = [10, 20, 30, 10, 20, 30];
    let i = 0;
    const svc = new ContainerService(
      fakeDocker(() => cpuSample(cpus[i++ % 6]!)),
      { history, historyIntervalMs: 55_000 },
    );
    history.record(1_000_000_000_000 - 25 * 3_600_000, [row('old/x', 1)]);
    svc.watch();
    await vi.advanceTimersByTimeAsync(55_000);
    svc.unwatch();
    const pd = history.since(0).find((s) => s.key === 'pd/web');
    expect(pd?.label).toBe('web');
    expect(pd?.points).toHaveLength(1);
    expect(pd?.points[0]).toMatchObject({ cpu: 20, memBytes: 1000, rxBps: null, txBps: null });
    expect(history.since(0).find((s) => s.key === 'old/x')).toBeUndefined();
  });

  it('computes network rates and nulls a negative delta', async () => {
    let n = 0;
    const totals = [1000, 2000, 500];
    const svc = new ContainerService(
      fakeDocker(() => ({
        ...cpuSample(10),
        networks: (() => {
          const rx = totals[n++]!;
          return { eth0: { rx_bytes: rx, tx_bytes: rx / 2 } };
        })(),
      })),
    );
    svc.watch();
    await vi.advanceTimersByTimeAsync(0);
    expect((await svc.list())[0]).toMatchObject({ rxBps: null, txBps: null });
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await svc.list())[0]).toMatchObject({ rxBps: 100, txBps: 50 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await svc.list())[0]).toMatchObject({ rxBps: null, txBps: null });
    svc.unwatch();
  });

  it('has null load for host-network and stopped containers', async () => {
    const svc = new ContainerService(fakeDocker(() => cpuSample(10), 'exited'));
    svc.watch();
    await vi.advanceTimersByTimeAsync(0);
    expect((await svc.list())[0]).toMatchObject({ cpuPercent: null, rxBps: null, txBps: null });
    svc.unwatch();
  });
});

describe('GET /api/containers/history', () => {
  it('requires a session', async () => {
    const app = await buildTestApp({
      containers: new ContainerService({} as DockerLike),
      containerHistory: { since: () => [] } as unknown as ContainerHistory,
    });
    const res = await app.inject({ method: 'GET', url: '/api/containers/history' });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('returns the last day of series', async () => {
    const since = vi.fn(() => [{ key: 'a', label: 'a', points: [] }]);
    const { app, cookie } = await buildLoggedInApp({
      containers: new ContainerService({} as DockerLike),
      containerHistory: { since } as unknown as ContainerHistory,
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/containers/history',
      headers: { cookie, origin: TEST_ORIGIN },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([{ key: 'a', label: 'a', points: [] }]);
    const arg = (since.mock.calls[0] as unknown as [number])[0];
    expect(Date.now() - arg).toBeGreaterThanOrEqual(86_400_000);
    await app.close();
  });
});
