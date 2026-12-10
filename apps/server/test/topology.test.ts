import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ContainerSummary, MetricsSnapshot, Topology } from '@sd/shared';
import { DockerUnavailableError } from '../src/docker/errors.js';
import { MetricsHistory } from '../src/metrics/history.js';
import type { MetricsSampler } from '../src/metrics/sampler.js';
import {
  buildTopology,
  loadTopologyConfig,
  TopologyConfigSchema,
  type TopologyConfig,
} from '../src/topology/topology.js';
import { buildLoggedInApp, buildTestApp } from './helpers.js';

function c(over: Partial<ContainerSummary> & { name: string }): ContainerSummary {
  return {
    id: `id-${over.name}`,
    project: null,
    service: null,
    state: 'running',
    status: 'Up',
    startedAt: null,
    exitCode: null,
    memoryBytes: null,
    protected: false,
    kind: null,
    ...over,
  };
}

const cfg: TopologyConfig = TopologyConfigSchema.parse({
  host: { label: 'strlts-server' },
  nodes: [
    { id: 'pokedrop', label: 'pokedrop', side: 'left', match: { project: 'pokedrop-prod' } },
    { id: 'minecraft', label: 'Minecraft', side: 'left', match: { kind: 'minecraft' } },
    {
      id: 'tailscale',
      label: 'Tailscale',
      side: 'right',
      static: { description: 'Funnel для pokedrop' },
    },
    { id: 'photos', label: 'Фото і відео', side: 'right', planned: true },
  ],
});
const host = { os: 'Debian', uptimeSec: 42 };
const poke = (n: number, state: ContainerSummary['state'] = 'running') =>
  c({ name: `poke-${n}`, project: 'pokedrop-prod', state });
const node = (t: Topology, id: string) => t.nodes.find((n) => n.id === id)!;

describe('buildTopology', () => {
  it('marks a fully running project ok', () => {
    const t = buildTopology(
      cfg,
      [1, 2, 3, 4, 5].map((n) => poke(n)),
      host,
    );
    expect(t.host).toEqual({ label: 'strlts-server', os: 'Debian', uptimeSec: 42 });
    expect(node(t, 'pokedrop')).toMatchObject({
      kind: 'project',
      status: 'ok',
      running: 5,
      total: 5,
      description: null,
    });
    expect(node(t, 'pokedrop').containerIds).toHaveLength(5);
  });

  it('partial when one exited, down when none run, down with zero containers', () => {
    const partial = buildTopology(cfg, [poke(1), poke(2, 'exited')], host);
    expect(node(partial, 'pokedrop')).toMatchObject({ status: 'partial', running: 1, total: 2 });
    const down = buildTopology(cfg, [poke(1, 'exited')], host);
    expect(node(down, 'pokedrop').status).toBe('down');
    const none = buildTopology(cfg, [], host);
    expect(node(none, 'pokedrop')).toMatchObject({ status: 'down', running: 0, total: 0 });
  });

  it('minecraft: running ok, exited or missing stopped', () => {
    const mc = (state: ContainerSummary['state']) => c({ name: 'mc', kind: 'minecraft', state });
    expect(node(buildTopology(cfg, [mc('running')], host), 'minecraft')).toMatchObject({
      kind: 'minecraft',
      status: 'ok',
    });
    expect(node(buildTopology(cfg, [mc('exited')], host), 'minecraft').status).toBe('stopped');
    expect(node(buildTopology(cfg, [], host), 'minecraft').status).toBe('stopped');
  });

  it('static and planned nodes', () => {
    const t = buildTopology(cfg, [], host);
    expect(node(t, 'tailscale')).toMatchObject({
      kind: 'static',
      status: 'static',
      description: 'Funnel для pokedrop',
      side: 'right',
    });
    expect(node(t, 'photos')).toMatchObject({
      kind: 'planned',
      status: 'planned',
      running: 0,
      total: 0,
    });
  });

  it('adds unknown projects and loose containers on the left after configured nodes', () => {
    const t = buildTopology(
      cfg,
      [
        c({ name: 'immich-server', project: 'immich' }),
        c({ name: 'immich-db', project: 'immich', state: 'exited' }),
        c({ name: 'loner' }),
      ],
      host,
    );
    expect(t.nodes.map((n) => n.id)).toEqual([
      'pokedrop',
      'minecraft',
      'tailscale',
      'photos',
      'project:immich',
      'container:loner',
    ]);
    expect(node(t, 'project:immich')).toMatchObject({
      label: 'immich',
      side: 'left',
      kind: 'project',
      status: 'partial',
      total: 2,
    });
    expect(node(t, 'container:loner').label).toBe('loner');
  });

  it('hides protected containers', () => {
    const t = buildTopology(
      cfg,
      [c({ name: 'panel', project: 'dashboard', protected: true }), poke(1)],
      host,
    );
    expect(t.nodes.map((n) => n.id)).toEqual(['pokedrop', 'minecraft', 'tailscale', 'photos']);
    expect(node(t, 'pokedrop').total).toBe(1);
  });
});

describe('loadTopologyConfig', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });
  async function file(content: string): Promise<string> {
    dir = await mkdtemp(join(tmpdir(), 'topo-'));
    const p = join(dir, 'c.json');
    await writeFile(p, content);
    return p;
  }

  it('defaults when the file is missing', async () => {
    expect(await loadTopologyConfig(join(tmpdir(), 'nope-topology.json'))).toEqual({
      host: { label: 'strlts-server' },
      nodes: [],
    });
  });

  it('parses a valid file', async () => {
    const parsed = await loadTopologyConfig(
      await file(JSON.stringify({ host: { label: 'x' }, nodes: [] })),
    );
    expect(parsed.host.label).toBe('x');
  });

  it('throws a clear error on invalid JSON or schema', async () => {
    await expect(loadTopologyConfig(await file('{oops'))).rejects.toThrow(/JSON/);
    await expect(loadTopologyConfig(await file('{"host":{},"nodes":[]}'))).rejects.toThrow(
      /Невалідний/,
    );
  });
});

describe('GET /api/topology', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });
  const history = new MetricsHistory(':memory:');
  const sampler = (latest: MetricsSnapshot | null) =>
    ({ latest: () => latest }) as unknown as MetricsSampler;
  const containers = { list: async () => [poke(1)] } as never;

  it('requires a session', async () => {
    app = await buildTestApp({
      containers,
      metrics: { sampler: sampler(null), history },
      topology: cfg,
    });
    expect((await app.inject({ method: 'GET', url: '/api/topology' })).statusCode).toBe(401);
  });

  it('returns host info from the latest sample', async () => {
    const snap = { os: 'Debian 12', uptimeSec: 99 } as MetricsSnapshot;
    const logged = await buildLoggedInApp({
      containers,
      metrics: { sampler: sampler(snap), history },
      topology: cfg,
    });
    app = logged.app;
    const res = await app.inject({
      method: 'GET',
      url: '/api/topology',
      headers: { cookie: logged.cookie },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<Topology>();
    expect(body.host).toEqual({ label: 'strlts-server', os: 'Debian 12', uptimeSec: 99 });
    expect(node(body, 'pokedrop').status).toBe('ok');
  });

  it('uses unknown/0 before the first sample', async () => {
    const logged = await buildLoggedInApp({
      containers,
      metrics: { sampler: sampler(null), history },
    });
    app = logged.app;
    const res = await app.inject({
      method: 'GET',
      url: '/api/topology',
      headers: { cookie: logged.cookie },
    });
    expect(res.json<Topology>().host).toEqual({
      label: 'strlts-server',
      os: 'unknown',
      uptimeSec: 0,
    });
  });

  it('answers 503 docker_unavailable when the socket-proxy is unreachable', async () => {
    const logged = await buildLoggedInApp({
      containers: {
        list: () => Promise.reject(new DockerUnavailableError()),
      } as never,
      metrics: { sampler: sampler(null), history },
    });
    app = logged.app;
    const res = await app.inject({
      method: 'GET',
      url: '/api/topology',
      headers: { cookie: logged.cookie },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: 'docker_unavailable',
      message:
        "Немає зв'язку з Docker (socket-proxy). Перевір: docker compose -f deploy/compose.yml ps",
    });
  });
});
