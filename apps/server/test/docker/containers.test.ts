import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DockerLike } from '../../src/docker/client.js';
import {
  ContainerNotFoundError,
  ContainerService,
  ProtectedContainerError,
} from '../../src/docker/containers.js';
import { DockerUnavailableError } from '../../src/docker/errors.js';
import { McService } from '../../src/minecraft/service.js';
import { buildLoggedInApp, buildTestApp, TEST_ORIGIN } from '../helpers.js';

const DOCKER_MESSAGE =
  "Немає зв'язку з Docker (socket-proxy). Перевір: docker compose -f deploy/compose.yml ps";
const refused = () =>
  Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:2375'), { code: 'ECONNREFUSED' });

const PROTECTED_ID = 'p'.repeat(64);
const MC_ID = 'm'.repeat(64);

function makeFake(overrides: Partial<DockerLike> = {}) {
  const calls: string[] = [];
  const events = new EventEmitter();
  const fake: DockerLike = {
    listContainers: async (): ReturnType<DockerLike['listContainers']> => [
      {
        Id: PROTECTED_ID,
        Names: ['/dashboard'],
        State: 'running',
        Status: 'Up 2 hours',
        Labels: {
          'com.docker.compose.project': 'infra',
          'com.docker.compose.service': 'dash',
          'dashboard.protected': 'true',
        },
      },
      {
        Id: MC_ID,
        Names: ['/mc'],
        State: 'exited',
        Status: 'Exited (1) 1 minute ago',
        Labels: { 'dashboard.kind': 'minecraft' },
      },
    ],
    getContainer: (id) => ({
      inspect: async () => ({
        State: {
          StartedAt: id === MC_ID ? '0001-01-01T00:00:00Z' : '2026-01-01T10:00:00Z',
          ExitCode: id === MC_ID ? 1 : 0,
        },
      }),
      start: async () => void calls.push(`start:${id}`),
      stop: async (o) => void calls.push(`stop:${id}:${o?.t}`),
      restart: async (o) => void calls.push(`restart:${id}:${o?.t}`),
      stats: async () => ({
        memory_stats: { usage: 1000, limit: 4000, stats: { inactive_file: 200 } },
      }),
    }),
    getEvents: async () => events as unknown as NodeJS.ReadableStream,
    ...overrides,
  };
  return { fake, calls, events };
}

describe('ContainerService', () => {
  afterEach(() => vi.useRealTimers());

  it('list() maps labels, name and inspect data', async () => {
    const svc = new ContainerService(makeFake().fake);
    const [dash, mc] = await svc.list();
    expect(dash).toMatchObject({
      id: PROTECTED_ID,
      name: 'dashboard',
      project: 'infra',
      service: 'dash',
      state: 'running',
      startedAt: '2026-01-01T10:00:00Z',
      exitCode: 0,
      protected: true,
      kind: null,
    });
    expect(mc).toMatchObject({
      name: 'mc',
      project: null,
      state: 'exited',
      startedAt: null,
      exitCode: 1,
      protected: false,
      kind: 'minecraft',
    });
    expect((await svc.findByKind('minecraft'))?.id).toBe(MC_ID);
  });

  it('refuses to stop a protected container but allows restart', async () => {
    const { fake, calls } = makeFake();
    const svc = new ContainerService(fake);
    await expect(svc.act(PROTECTED_ID, 'stop')).rejects.toBeInstanceOf(ProtectedContainerError);
    await svc.act(PROTECTED_ID, 'restart', { timeoutSec: 10 });
    expect(calls).toEqual([`restart:${PROTECTED_ID}:10`]);
  });

  it('throws ContainerNotFoundError for unknown ids', async () => {
    const svc = new ContainerService(makeFake().fake);
    await expect(svc.act('nope', 'start')).rejects.toBeInstanceOf(ContainerNotFoundError);
  });

  it('maps connection failures to DockerUnavailableError, other errors pass through', async () => {
    for (const err of [
      refused(),
      Object.assign(new Error('x'), { code: 'ECONNRESET' }),
      Object.assign(new Error('x'), { code: 'ENOTFOUND' }),
      Object.assign(new Error('x'), { code: 'ETIMEDOUT' }),
      Object.assign(new Error('x'), { code: 'EPIPE' }),
      new Error('socket hang up'),
    ]) {
      const svc = new ContainerService(
        makeFake({ listContainers: () => Promise.reject(err) }).fake,
      );
      await expect(svc.list()).rejects.toBeInstanceOf(DockerUnavailableError);
      await expect(svc.act(MC_ID, 'start')).rejects.toBeInstanceOf(DockerUnavailableError);
    }
    const { fake } = makeFake();
    const base = fake.getContainer.bind(fake);
    fake.getContainer = (id) => ({ ...base(id), start: () => Promise.reject(refused()) });
    await expect(new ContainerService(fake).act(MC_ID, 'start')).rejects.toBeInstanceOf(
      DockerUnavailableError,
    );
    const other = new ContainerService(
      makeFake({ listContainers: () => Promise.reject(new Error('boom')) }).fake,
    );
    await expect(other.list()).rejects.not.toBeInstanceOf(DockerUnavailableError);
  });

  it('treats Docker 304 as success', async () => {
    const { fake } = makeFake();
    const base = fake.getContainer.bind(fake);
    fake.getContainer = (id) => ({
      ...base(id),
      start: async () => {
        throw Object.assign(new Error('not modified'), { statusCode: 304 });
      },
    });
    await new ContainerService(fake).act(MC_ID, 'start');
  });

  it('watch() reports memory (minus inactive file), emits on events, and unwatch() stops', async () => {
    vi.useFakeTimers();
    const { fake, events } = makeFake();
    const svc = new ContainerService(fake, { statsIntervalMs: 10_000 });
    const changes: number[] = [];
    svc.on('change', (list: unknown[]) => changes.push(list.length));
    svc.watch();
    await vi.advanceTimersByTimeAsync(0);
    expect((await svc.list())[0]?.memoryBytes).toBe(800);
    const runningId = (await svc.list())[0]!.id;
    expect(svc.memoryLimitBytes(runningId)).toBe(4000);
    expect(svc.memoryLimitBytes('unknown')).toBeNull();
    const before = changes.length;
    events.emit('data', Buffer.from('{}'));
    await vi.advanceTimersByTimeAsync(500);
    expect(changes.length).toBeGreaterThan(before);
    svc.unwatch();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('coalesces an event burst into at most two list() runs and filters event types', async () => {
    vi.useFakeTimers();
    const { fake, events } = makeFake();
    let listed = 0;
    const baseList = fake.listContainers;
    fake.listContainers = async (o) => {
      listed++;
      return baseList(o);
    };
    let filters: Record<string, string[]> = {};
    fake.getEvents = async (o) => {
      filters = o.filters;
      return events as unknown as NodeJS.ReadableStream;
    };
    const svc = new ContainerService(fake, { statsIntervalMs: 1_000_000 });
    svc.on('change', () => undefined);
    svc.watch();
    await vi.advanceTimersByTimeAsync(1000);
    expect(filters.event).toEqual(expect.arrayContaining(['start', 'die', 'health_status']));
    expect(filters.event).not.toContain('exec_start');
    listed = 0;
    for (let i = 0; i < 10; i++) events.emit('data', Buffer.from('{}'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(listed).toBeLessThanOrEqual(2);
    expect(listed).toBeGreaterThan(0);
    svc.unwatch();
  });

  it('act() does not inspect containers and rejects id prefixes', async () => {
    const { fake, calls } = makeFake();
    let inspected = 0;
    const base = fake.getContainer.bind(fake);
    fake.getContainer = (id) => ({
      ...base(id),
      inspect: async () => {
        inspected++;
        return {};
      },
    });
    const svc = new ContainerService(fake);
    await svc.act(MC_ID, 'start');
    expect(inspected).toBe(0);
    expect(calls).toEqual([`start:${MC_ID}`]);
    await expect(svc.act('m', 'start')).rejects.toBeInstanceOf(ContainerNotFoundError);
    expect(await svc.get('m')).toBeNull();
  });

  it('survives event stream errors and a container vanishing before stats', async () => {
    vi.useFakeTimers();
    const warn = vi.fn();
    const { fake, events } = makeFake();
    const base = fake.getContainer.bind(fake);
    fake.getContainer = (id) => ({
      ...base(id),
      stats: async () => {
        throw new Error('no such container');
      },
    });
    let subscribed = 0;
    fake.getEvents = async () => {
      subscribed++;
      return events as unknown as NodeJS.ReadableStream;
    };
    const svc = new ContainerService(fake, { resubscribeDelayMs: 5000, logger: { warn } });
    svc.watch();
    await vi.advanceTimersByTimeAsync(0);
    expect(subscribed).toBe(1);
    events.emit('error', new Error('boom'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(subscribed).toBe(2);
    expect(warn).toHaveBeenCalled();
    svc.unwatch();
  });
});

describe('container routes', () => {
  it('requires a session', async () => {
    const app = await buildTestApp({ containers: new ContainerService(makeFake().fake) });
    const res = await app.inject({ method: 'GET', url: '/api/containers' });
    expect(res.statusCode).toBe(401);
    const post = await app.inject({
      method: 'POST',
      url: `/api/containers/${MC_ID}/start`,
      headers: { origin: TEST_ORIGIN },
    });
    expect(post.statusCode).toBe(401);
  });

  it('lists containers', async () => {
    const { app, cookie } = await buildLoggedInApp({
      containers: new ContainerService(makeFake().fake),
    });
    const res = await app.inject({ method: 'GET', url: '/api/containers', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(2);
  });

  it('answers 403 when stopping a protected container', async () => {
    const { app, headers } = await buildLoggedInApp({
      containers: new ContainerService(makeFake().fake),
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/containers/${PROTECTED_ID}/stop`,
      headers,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: 'protected',
      message: 'Цей контейнер можна лише перезапустити',
    });
  });

  it('answers 204, 404 and 400', async () => {
    const { app, headers } = await buildLoggedInApp({
      containers: new ContainerService(makeFake().fake),
    });
    const ok = await app.inject({ method: 'POST', url: `/api/containers/${MC_ID}/start`, headers });
    expect(ok.statusCode).toBe(204);
    const prefix = await app.inject({ method: 'POST', url: '/api/containers/m/start', headers });
    expect(prefix.statusCode).toBe(404);
    const missing = await app.inject({ method: 'POST', url: '/api/containers/nope/stop', headers });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'not_found', message: 'Контейнер не знайдено' });
    const bad = await app.inject({
      method: 'POST',
      url: `/api/containers/${MC_ID}/explode`,
      headers,
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'bad_action', message: 'Невідома дія' });
  });

  it('answers 503 docker_unavailable when the socket-proxy is unreachable', async () => {
    const { app, headers, cookie } = await buildLoggedInApp({
      containers: new ContainerService(
        makeFake({ listContainers: () => Promise.reject(refused()) }).fake,
      ),
    });
    const list = await app.inject({ method: 'GET', url: '/api/containers', headers: { cookie } });
    expect(list.statusCode).toBe(503);
    expect(list.json()).toEqual({ error: 'docker_unavailable', message: DOCKER_MESSAGE });
    const act = await app.inject({
      method: 'POST',
      url: `/api/containers/${MC_ID}/restart`,
      headers,
    });
    expect(act.statusCode).toBe(503);
    expect(act.json()).toEqual({ error: 'docker_unavailable', message: DOCKER_MESSAGE });
  });

  it('starting the Minecraft container goes through the port check', async () => {
    const { fake, calls } = makeFake();
    const containers = new ContainerService(fake);
    const busy = { value: true };
    const minecraft = new McService({
      containers,
      rcon: { send: async () => '', close: async () => undefined },
      portInUse: async () => busy.value,
      readOps: async () => [],
      mcPort: 25588,
    });
    const { app, headers } = await buildLoggedInApp({ containers, minecraft });
    const res = await app.inject({
      method: 'POST',
      url: `/api/containers/${MC_ID}/start`,
      headers,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: 'mc_port_busy',
      message: 'Порт 25588 уже зайнятий: мабуть, запущено ./run.sh. Зупини його і спробуй знову',
    });
    expect(calls).toEqual([]);
    busy.value = false;
    const ok = await app.inject({ method: 'POST', url: `/api/containers/${MC_ID}/start`, headers });
    expect(ok.statusCode).toBe(204);
    expect(calls).toEqual([`start:${MC_ID}`]);
    // Other containers start directly.
    const other = await app.inject({
      method: 'POST',
      url: `/api/containers/${PROTECTED_ID}/start`,
      headers,
    });
    expect(other.statusCode).toBe(204);
    expect(calls).toEqual([`start:${MC_ID}`, `start:${PROTECTED_ID}`]);
    await app.close();
  });
});
