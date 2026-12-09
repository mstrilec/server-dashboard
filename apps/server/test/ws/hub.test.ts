import { EventEmitter } from 'node:events';
import type { ContainerSummary, MetricsSnapshot } from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type WebSocket from 'ws';
import type { ContainerService } from '../../src/docker/containers.js';
import type { LogsDocker } from '../../src/docker/client.js';
import type { MetricsSampler } from '../../src/metrics/sampler.js';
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

  it('answers invalid messages and unknown containers with errors', async () => {
    const { ws, next } = await connect();
    ws.send('not json');
    expect(await next()).toEqual({ type: 'error', message: 'Невідоме повідомлення' });
    send(ws, { type: 'subscribe', channel: 'nope' });
    expect(await next()).toEqual({ type: 'error', message: 'Невідоме повідомлення' });
    send(ws, { type: 'subscribe', channel: 'logs:ghost' });
    expect(await next()).toEqual({ type: 'error', message: 'Контейнер не знайдено' });
    expect(logs.streamLogs).not.toHaveBeenCalled();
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
