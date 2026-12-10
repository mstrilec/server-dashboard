import { EventEmitter } from 'node:events';
import type { ContainerSummary, McState, MetricsSnapshot } from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type WebSocket from 'ws';
import type { ContainerService } from '../../src/docker/containers.js';
import type { LogsDocker } from '../../src/docker/client.js';
import type { McService } from '../../src/minecraft/service.js';
import type { MetricsSampler } from '../../src/metrics/sampler.js';
import { DockerUnavailableError } from '../../src/docker/errors.js';
import * as logs from '../../src/docker/logs.js';
import { buildLoggedInApp, buildTestApp, TEST_ORIGIN } from '../helpers.js';

vi.mock('../../src/docker/logs.js', async (orig) => {
  const actual = await orig<typeof import('../../src/docker/logs.js')>();
  return { ...actual, streamLogs: vi.fn() };
});

const SNAP = { ts: 1, cpu: { percent: 5 } } as unknown as MetricsSnapshot;
const summary = (id: string) => ({ id, name: id }) as unknown as ContainerSummary;

function fakes() {
  const sampler = Object.assign(new EventEmitter(), {
    latest: () => SNAP,
  }) as unknown as MetricsSampler & EventEmitter;
  const containers = Object.assign(new EventEmitter(), {
    list: async () => [summary('x')],
    get: async (id: string) => (id === 'x' ? summary('x') : null),
  }) as unknown as ContainerService & EventEmitter;
  const docker = {} as LogsDocker;
  return { sampler, containers, docker };
}

/** Collects messages; resolves `next()` with the following one. */
function collect(ws: WebSocket) {
  const msgs: Array<Record<string, unknown>> = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (d) => {
    msgs.push(JSON.parse(String(d)));
    waiters.splice(0).forEach((w) => w());
  });
  let cursor = 0;
  const next = async () => {
    const n = ++cursor;
    while (msgs.length < n) await new Promise<void>((r) => waiters.push(r));
    return msgs[n - 1]!;
  };
  return { msgs, next };
}
const send = (ws: WebSocket, m: unknown) => ws.send(JSON.stringify(m));
const settle = () => new Promise((r) => setTimeout(r, 50));

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.mocked(logs.streamLogs).mockReset();
});

describe('ws hub', () => {
  it('rejects the upgrade without a session cookie (no socket, no data)', async () => {
    const f = fakes();
    app = await buildTestApp({
      metrics: { sampler: f.sampler, history: {} as never },
      containers: f.containers,
      docker: f.docker,
    });
    await expect(app.injectWS('/api/ws', { headers: { origin: TEST_ORIGIN } })).rejects.toThrow();
  });

  it('rejects a foreign Origin and a missing Origin even with a valid session', async () => {
    const f = fakes();
    const logged = await buildLoggedInApp({
      metrics: { sampler: f.sampler, history: {} as never },
      containers: f.containers,
      docker: f.docker,
    });
    app = logged.app;
    await expect(
      app.injectWS('/api/ws', { headers: { cookie: logged.cookie, origin: 'http://evil.test' } }),
    ).rejects.toThrow();
    await expect(app.injectWS('/api/ws', { headers: { cookie: logged.cookie } })).rejects.toThrow();
  });

  async function connect() {
    const f = fakes();
    const logged = await buildLoggedInApp({
      metrics: { sampler: f.sampler, history: {} as never },
      containers: f.containers,
      docker: f.docker,
    });
    app = logged.app;
    const ws = await app.injectWS('/api/ws', { headers: logged.headers });
    return { f, ws, ...collect(ws) };
  }

  it('sends the latest metrics on subscribe and broadcasts only to subscribers', async () => {
    const { f, ws, next, msgs } = await connect();
    f.sampler.emit('snapshot', SNAP);
    await settle();
    expect(msgs).toEqual([]);
    send(ws, { type: 'subscribe', channel: 'metrics' });
    expect(await next()).toEqual({ type: 'metrics', data: SNAP });
    f.sampler.emit('snapshot', SNAP);
    expect(await next()).toEqual({ type: 'metrics', data: SNAP });
    send(ws, { type: 'unsubscribe', channel: 'metrics' });
    await settle();
    f.sampler.emit('snapshot', SNAP);
    await settle();
    expect(msgs).toHaveLength(2);
  });

  it('sends the container list on subscribe and on change', async () => {
    const { f, ws, next } = await connect();
    send(ws, { type: 'subscribe', channel: 'containers' });
    expect(await next()).toEqual({ type: 'containers', data: [summary('x')] });
    f.containers.emit('change', [summary('y')]);
    expect(await next()).toEqual({ type: 'containers', data: [summary('y')] });
  });

  it('names the containers channel when Docker is unreachable, then recovers on change', async () => {
    const { f, ws, next } = await connect();
    const message =
      "Немає зв'язку з Docker (socket-proxy). Перевір: docker compose -f deploy/compose.yml ps";
    vi.spyOn(f.containers, 'list').mockRejectedValueOnce(new DockerUnavailableError());
    send(ws, { type: 'subscribe', channel: 'containers' });
    expect(await next()).toEqual({ type: 'error', message, channel: 'containers' });
    // Still subscribed: the next successful listing reaches the page.
    f.containers.emit('change', [summary('y')]);
    expect(await next()).toEqual({ type: 'containers', data: [summary('y')] });
  });

  it('names the logs channel when Docker is unreachable during the container lookup', async () => {
    const { f, ws, next } = await connect();
    vi.spyOn(f.containers, 'get').mockRejectedValue(new DockerUnavailableError());
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    expect(await next()).toMatchObject({ type: 'error', channel: 'logs:x' });
    expect(logs.streamLogs).not.toHaveBeenCalled();
  });

  it('answers invalid messages and unknown containers with errors', async () => {
    const { ws, next } = await connect();
    ws.send('not json');
    expect(await next()).toEqual({ type: 'error', message: 'Невідоме повідомлення' });
    send(ws, { type: 'subscribe', channel: 'nope' });
    expect(await next()).toEqual({ type: 'error', message: 'Невідоме повідомлення' });
    send(ws, { type: 'subscribe', channel: 'logs:ghost' });
    expect(await next()).toEqual({
      type: 'error',
      message: 'Контейнер не знайдено',
      channel: 'logs:ghost',
    });
    expect(logs.streamLogs).not.toHaveBeenCalled();
  });

  it('names the channel when the log stream cannot be opened', async () => {
    vi.mocked(logs.streamLogs).mockRejectedValue(new Error('docker down'));
    const { ws, next } = await connect();
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    expect(await next()).toEqual({
      type: 'error',
      message: 'Не вдалося отримати логи',
      channel: 'logs:x',
    });
  });

  it('shares one log stream and stops it when the last subscriber leaves', async () => {
    const stop = vi.fn();
    let onLines!: (l: string[]) => void;
    vi.mocked(logs.streamLogs).mockImplementation(async (_d, _id, o) => {
      onLines = o.onLines;
      return stop;
    });
    const { ws, next } = await connect();
    const ws2 = await app!.injectWS('/api/ws', {
      headers: { cookie: await buildLoggedInCookie(), origin: TEST_ORIGIN },
    });
    const c2 = collect(ws2);
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    send(ws2, { type: 'subscribe', channel: 'logs:x' });
    await settle();
    expect(logs.streamLogs).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logs.streamLogs).mock.calls[0]![2].tail).toBe(500);
    onLines(['l1', 'l2']);
    expect(await next()).toEqual({ type: 'log', containerId: 'x', lines: ['l1', 'l2'] });
    expect(await c2.next()).toEqual({ type: 'log', containerId: 'x', lines: ['l1', 'l2'] });
    send(ws, { type: 'unsubscribe', channel: 'logs:x' });
    await settle();
    expect(stop).not.toHaveBeenCalled();
    send(ws2, { type: 'unsubscribe', channel: 'logs:x' });
    await settle();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('stops the log stream when the subscribed socket closes', async () => {
    const stop = vi.fn();
    vi.mocked(logs.streamLogs).mockResolvedValue(stop);
    const { ws } = await connect();
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    await settle();
    const closed = new Promise((r) => ws.once('close', r));
    ws.terminate();
    await closed;
    await settle();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  type Opts = Parameters<typeof logs.streamLogs>[2];
  function captureStreams() {
    const calls: Opts[] = [];
    vi.mocked(logs.streamLogs).mockImplementation(async (_d, _id, o) => {
      calls.push(o);
      return () => {};
    });
    return calls;
  }
  const running = [{ id: 'x', state: 'running' }];

  it('re-attaches with `since` when the container runs again after the stream ended', async () => {
    const calls = captureStreams();
    const { f, ws, next } = await connect();
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    await settle();
    expect(calls[0]!.tail).toBe(500);
    calls[0]!.onLines(['old']);
    calls[0]!.onEnd!();
    expect(await next()).toEqual({ type: 'log', containerId: 'x', lines: ['old'] });
    f.containers.emit('change', [{ id: 'x', state: 'exited' }]);
    await settle();
    expect(calls).toHaveLength(1);
    f.containers.emit('change', running);
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.tail).toBeUndefined();
    expect(calls[1]!.since).toEqual(expect.any(Number));
    calls[1]!.onLines(['new']);
    expect(await next()).toEqual({ type: 'log', containerId: 'x', lines: ['new'] });
  });

  it('follows a container that was stopped when subscribed, once it starts', async () => {
    const calls = captureStreams();
    const { f, ws, next } = await connect();
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    await settle();
    calls[0]!.onEnd!(); // stopped container: stream ends right after the tail
    f.containers.emit('change', running);
    await settle();
    expect(calls).toHaveLength(2);
    calls[1]!.onLines(['started']);
    expect(await next()).toEqual({ type: 'log', containerId: 'x', lines: ['started'] });
  });

  it('re-subscribing to a held logs channel revives an ended feed', async () => {
    const calls = captureStreams();
    const { ws } = await connect();
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    await settle();
    calls[0]!.onEnd!();
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.since).toEqual(expect.any(Number));
  });

  it('honours an unsubscribe that lands while the container lookup is in flight', async () => {
    const calls = captureStreams();
    const { f, ws, msgs } = await connect();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    (f.containers as unknown as { get: (id: string) => Promise<unknown> }).get = async () => {
      await gate;
      return summary('x');
    };
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    send(ws, { type: 'unsubscribe', channel: 'logs:x' });
    await settle();
    release();
    await settle();
    expect(calls).toHaveLength(0);
    expect(msgs).toEqual([]);
  });

  it('batches log lines at 200 per message', async () => {
    let onLines!: (l: string[]) => void;
    vi.mocked(logs.streamLogs).mockImplementation(async (_d, _id, o) => {
      onLines = o.onLines;
      return () => {};
    });
    const { ws, next } = await connect();
    send(ws, { type: 'subscribe', channel: 'logs:x' });
    await settle();
    onLines(Array.from({ length: 450 }, (_, i) => `l${i}`));
    const a = await next();
    const b = await next();
    const c = await next();
    expect([a, b, c].map((m) => (m.lines as string[]).length)).toEqual([200, 200, 50]);
  });
});

async function buildLoggedInCookie(): Promise<string> {
  const { loginCookie } = await import('../helpers.js');
  return loginCookie(app!);
}

describe('ws hub minecraft channel', () => {
  const MC_STATE = { status: 'running', containerId: 'mc1', players: [] } as unknown as McState;

  async function connectMc() {
    const f = fakes();
    f.containers.get = async (id: string) => summary(id);
    const mc = Object.assign(new EventEmitter(), {
      state: () => MC_STATE,
      startPolling: vi.fn(),
      stopPolling: vi.fn(),
    });
    const logged = await buildLoggedInApp({
      metrics: { sampler: f.sampler, history: {} as never },
      containers: f.containers,
      docker: f.docker,
      minecraft: mc as unknown as McService,
    });
    app = logged.app;
    const open = async () => {
      const ws = await app!.injectWS('/api/ws', { headers: logged.headers });
      return { ws, ...collect(ws) };
    };
    return { mc, open };
  }

  it('sends the state on subscribe, broadcasts changes, polls only while subscribed', async () => {
    const { mc, open } = await connectMc();
    const a = await open();
    const b = await open();
    send(a.ws, { type: 'subscribe', channel: 'minecraft' });
    expect(await a.next()).toEqual({ type: 'minecraft', data: MC_STATE });
    send(b.ws, { type: 'subscribe', channel: 'minecraft' });
    expect(await b.next()).toEqual({ type: 'minecraft', data: MC_STATE });
    expect(mc.startPolling).toHaveBeenCalled();

    const changed = { ...MC_STATE, status: 'stopped' };
    mc.emit('state', changed);
    expect(await a.next()).toEqual({ type: 'minecraft', data: changed });
    expect(await b.next()).toEqual({ type: 'minecraft', data: changed });

    send(a.ws, { type: 'unsubscribe', channel: 'minecraft' });
    await settle();
    expect(mc.stopPolling).not.toHaveBeenCalled(); // b is still subscribed
    b.ws.terminate(); // socket close counts as the last unsubscribe
    await vi.waitFor(() => expect(mc.stopPolling).toHaveBeenCalled());
  });

  it('an explicit unsubscribe by the last subscriber stops polling', async () => {
    const { mc, open } = await connectMc();
    const a = await open();
    send(a.ws, { type: 'subscribe', channel: 'minecraft' });
    await a.next();
    send(a.ws, { type: 'unsubscribe', channel: 'minecraft' });
    await vi.waitFor(() => expect(mc.stopPolling).toHaveBeenCalled());
  });

  it('publishes echo lines to logs:<mcId> subscribers only', async () => {
    vi.mocked(logs.streamLogs).mockResolvedValue(vi.fn());
    const { mc, open } = await connectMc();
    const a = await open();
    const other = await open();
    send(a.ws, { type: 'subscribe', channel: 'logs:mc1' });
    await settle();
    mc.emit('echo', ['[Панель] op Oleh', 'Made Oleh a server operator']);
    expect(await a.next()).toEqual({
      type: 'log',
      containerId: 'mc1',
      lines: ['[Панель] op Oleh', 'Made Oleh a server operator'],
    });
    await settle();
    expect(other.msgs).toEqual([]);
  });
});
