import fastifyWebsocket from '@fastify/websocket';
import {
  ClientMessageSchema,
  type Channel,
  type ContainerSummary,
  type McState,
  type ServerMessage,
  type WorldState,
} from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import type WebSocket from 'ws';
import { isAllowedOrigin } from '../auth/origin.js';
import type { LogsDocker } from '../docker/client.js';
import type { ContainerService } from '../docker/containers.js';
import { DockerUnavailableError } from '../docker/errors.js';
import { streamLogs } from '../docker/logs.js';
import type { McService } from '../minecraft/service.js';
import type { WorldService } from '../minecraft/world.js';
import type { MetricsSampler } from '../metrics/sampler.js';

const TAIL = 500;
const BATCH_LINES = 200;
const BATCH_MS = 100;
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;
const OPEN = 1;

export interface HubDeps {
  containers: ContainerService;
  sampler: MetricsSampler;
  docker: LogsDocker;
  minecraft?: McService;
  world?: WorldService;
  origins: string[];
}

/** One shared docker log stream per container, fanned out to its subscribers. */
interface LogFeed {
  sockets: Set<WebSocket>;
  /** Last TAIL lines, replayed to late joiners. */
  recent: string[];
  pending: string[];
  timer: NodeJS.Timeout | null;
  stop: (() => void) | null;
  /** Destroyed: no subscribers left (or shutdown). */
  closed: boolean;
  /** Bumped on every (re)attach so callbacks of an older docker stream are ignored. */
  gen: number;
  attaching: boolean;
  /** Unix seconds when the docker stream ended; null while streaming. Subscribers stay attached. */
  endedAt: number | null;
}

export class Hub {
  private readonly subs = new Map<WebSocket, Set<Channel>>();
  private readonly feeds = new Map<string, LogFeed>();
  /** logs subscriptions whose container lookup is still in flight. */
  private readonly pendingLogs = new WeakMap<WebSocket, Set<Channel>>();

  constructor(private readonly deps: HubDeps) {}

  async register(app: FastifyInstance): Promise<void> {
    await app.register(fastifyWebsocket);
    const { containers, sampler, origins } = this.deps;

    const onSnapshot = (data: unknown) =>
      this.publish('metrics', { type: 'metrics', data } as ServerMessage);
    const onChange = (data: ContainerSummary[]) => {
      this.publish('containers', { type: 'containers', data });
      this.reattachEnded(data);
    };
    const mc = this.deps.minecraft;
    const onMcState = (data: McState) => this.publish('minecraft', { type: 'minecraft', data });
    const onMcEcho = (lines: string[]) => {
      const id = mc?.state().containerId;
      if (id) this.publish(`logs:${id}`, { type: 'log', containerId: id, lines });
    };
    const world = this.deps.world;
    const onWorldState = (data: WorldState) => this.publish('world', { type: 'world', data });
    sampler.on('snapshot', onSnapshot);
    containers.on('change', onChange);
    mc?.on('state', onMcState);
    mc?.on('echo', onMcEcho);
    world?.on('state', onWorldState);
    app.addHook('onClose', async () => {
      sampler.off('snapshot', onSnapshot);
      containers.off('change', onChange);
      mc?.off('state', onMcState);
      mc?.off('echo', onMcEcho);
      world?.off('state', onWorldState);
      mc?.stopPolling();
      world?.stopPolling();
      this.closeAll();
    });

    app.get(
      '/api/ws',
      {
        websocket: true,
        // Runs before the upgrade (after the global session hook, which answers 401).
        // The global origin guard skips GET, so the WS handshake checks Origin itself.
        onRequest: async (request, reply) => {
          if (!isAllowedOrigin(request.headers.origin, origins)) {
            return reply
              .code(403)
              .send({ error: 'bad_origin', message: 'Запит з недозволеного джерела' });
          }
        },
      },
      (socket) => {
        this.subs.set(socket, new Set());
        socket.on('message', (raw) => {
          void this.onMessage(socket, raw).catch((err: unknown) => {
            app.log.warn({ err }, 'ws message handler failed');
            this.send(socket, { type: 'error', message: 'Внутрішня помилка' });
          });
        });
        const drop = () => this.dropSocket(socket);
        socket.on('close', drop);
        socket.on('error', drop);
      },
    );
  }

  /** Sends `msg` to every socket subscribed to `channel`. */
  publish(channel: Channel, msg: ServerMessage): void {
    for (const [socket, channels] of this.subs) {
      if (channels.has(channel)) this.send(socket, msg);
    }
  }

  private send(socket: WebSocket, msg: ServerMessage): void {
    if (socket.readyState !== OPEN) return;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      socket.terminate(); // consumer too slow; its 'close' event cleans up
      return;
    }
    try {
      socket.send(JSON.stringify(msg));
    } catch {
      socket.terminate();
    }
  }

  private async onMessage(socket: WebSocket, raw: unknown): Promise<void> {
    let json: unknown;
    try {
      json = JSON.parse(String(raw));
    } catch {
      json = null;
    }
    const parsed = ClientMessageSchema.safeParse(json);
    if (!parsed.success) {
      this.send(socket, { type: 'error', message: 'Невідоме повідомлення' });
      return;
    }
    const { type, channel } = parsed.data;
    if (type === 'unsubscribe') return this.unsubscribe(socket, channel);
    await this.subscribe(socket, channel);
  }

  private async subscribe(socket: WebSocket, channel: Channel): Promise<void> {
    const mine = this.subs.get(socket);
    if (!mine) return;
    if (mine.has(channel)) {
      // Already subscribed: for logs, make sure the feed is alive (it may have ended).
      if (channel.startsWith('logs:') && !this.pendingLogs.get(socket)?.has(channel)) {
        this.resumeFeed(socket, channel.slice('logs:'.length));
      }
      return;
    }

    if (channel === 'metrics') {
      mine.add(channel);
      const data = this.deps.sampler.latest();
      if (data) this.send(socket, { type: 'metrics', data });
    } else if (channel === 'containers') {
      // Stays subscribed even if the listing fails: the next `change` brings the data.
      mine.add(channel);
      let data: ContainerSummary[];
      try {
        data = await this.deps.containers.list();
      } catch (err) {
        if (!(err instanceof DockerUnavailableError)) throw err;
        this.send(socket, { type: 'error', message: err.message, channel });
        return;
      }
      this.send(socket, { type: 'containers', data });
    } else if (channel === 'minecraft' && this.deps.minecraft) {
      mine.add(channel);
      this.send(socket, { type: 'minecraft', data: this.deps.minecraft.state() });
      this.deps.minecraft.startPolling(); // idempotent; the first tick emits any change
    } else if (channel === 'world' && this.deps.world) {
      mine.add(channel);
      this.send(socket, { type: 'world', data: this.deps.world.state() });
      this.deps.world.startPolling(); // idempotent
    } else if (channel.startsWith('logs:')) {
      const id = channel.slice('logs:'.length);
      // Record the subscription before awaiting so an unsubscribe in the window is honoured.
      mine.add(channel);
      const pending = this.pendingLogs.get(socket) ?? new Set<Channel>();
      pending.add(channel);
      this.pendingLogs.set(socket, pending);
      let found: unknown;
      let lookupError: DockerUnavailableError | null = null;
      try {
        found = await this.deps.containers.get(id);
      } catch (err) {
        if (!(err instanceof DockerUnavailableError)) {
          mine.delete(channel);
          throw err;
        }
        lookupError = err;
      } finally {
        pending.delete(channel);
      }
      if (!mine.has(channel) || !this.subs.has(socket)) return; // unsubscribed / closed meanwhile
      if (lookupError || !found) {
        mine.delete(channel);
        const message = lookupError?.message ?? 'Контейнер не знайдено';
        this.send(socket, { type: 'error', message, channel });
        return;
      }
      this.joinFeed(socket, id);
    } else {
      this.send(socket, { type: 'error', message: 'Невідоме повідомлення' });
    }
  }

  private unsubscribe(socket: WebSocket, channel: Channel): void {
    const mine = this.subs.get(socket);
    if (!mine?.delete(channel)) return;
    if (channel.startsWith('logs:')) this.leaveFeed(socket, channel.slice('logs:'.length));
    if (channel === 'minecraft') this.stopMcPollingIfIdle();
    if (channel === 'world') this.stopWorldPollingIfIdle();
  }

  private stopMcPollingIfIdle(): void {
    for (const channels of this.subs.values()) if (channels.has('minecraft')) return;
    this.deps.minecraft?.stopPolling();
  }

  private stopWorldPollingIfIdle(): void {
    for (const channels of this.subs.values()) if (channels.has('world')) return;
    this.deps.world?.stopPolling();
  }

  private dropSocket(socket: WebSocket): void {
    const mine = this.subs.get(socket);
    if (!mine) return;
    this.subs.delete(socket);
    for (const channel of mine) {
      if (channel.startsWith('logs:')) this.leaveFeed(socket, channel.slice('logs:'.length));
    }
    if (mine.has('minecraft')) this.stopMcPollingIfIdle();
    if (mine.has('world')) this.stopWorldPollingIfIdle();
  }

  private joinFeed(socket: WebSocket, id: string): void {
    const feed = this.feeds.get(id);
    if (feed) {
      this.flushFeed(id, feed); // so the replay below doesn't duplicate pending lines
      if (feed.recent.length) {
        this.send(socket, { type: 'log', containerId: id, lines: [...feed.recent] });
      }
      feed.sockets.add(socket);
      return;
    }
    const created: LogFeed = {
      sockets: new Set([socket]),
      recent: [],
      pending: [],
      timer: null,
      stop: null,
      closed: false,
      gen: 0,
      attaching: false,
      endedAt: null,
    };
    this.feeds.set(id, created);
    this.attach(id, created);
  }

  /** Re-attaches an ended feed (new output only); recreates a missing one. */
  private resumeFeed(socket: WebSocket, id: string): void {
    const feed = this.feeds.get(id);
    if (!feed) this.joinFeed(socket, id);
    else if (feed.endedAt !== null && !feed.attaching) this.attach(id, feed, feed.endedAt);
  }

  /** Container list changed: feeds whose stream ended follow the container once it runs again. */
  private reattachEnded(summaries: ContainerSummary[]): void {
    for (const [id, feed] of this.feeds) {
      if (feed.endedAt === null || feed.attaching) continue;
      if (summaries.some((c) => c.id === id && c.state === 'running')) {
        this.attach(id, feed, feed.endedAt);
      }
    }
  }

  /** Starts a docker log stream: initial tail, or only output since `since` (unix seconds). */
  private attach(id: string, feed: LogFeed, since?: number): void {
    const gen = ++feed.gen;
    feed.attaching = true;
    feed.endedAt = null;
    streamLogs(this.deps.docker, id, {
      ...(since === undefined ? { tail: TAIL } : { since }),
      onLines: (lines) => {
        if (gen === feed.gen) this.pushLines(id, feed, lines);
      },
      onEnd: () => {
        if (gen !== feed.gen || feed.closed) return;
        this.flushFeed(id, feed);
        feed.stop = null;
        feed.endedAt = Math.floor(Date.now() / 1000);
      },
    }).then(
      (stop) => {
        feed.attaching = false;
        if (feed.closed || gen !== feed.gen) stop();
        else if (feed.endedAt === null) feed.stop = stop;
      },
      () => {
        feed.attaching = false;
        if (feed.closed || gen !== feed.gen) return;
        if (since !== undefined) {
          feed.endedAt = since; // retry on the next container change
          return;
        }
        const sockets = [...feed.sockets];
        this.destroyFeed(id, feed);
        for (const s of sockets) {
          this.subs.get(s)?.delete(`logs:${id}`);
          this.send(s, {
            type: 'error',
            message: 'Не вдалося отримати логи',
            channel: `logs:${id}`,
          });
        }
      },
    );
  }

  private leaveFeed(socket: WebSocket, id: string): void {
    const feed = this.feeds.get(id);
    if (!feed) return;
    feed.sockets.delete(socket);
    if (feed.sockets.size === 0) this.destroyFeed(id, feed);
  }

  private destroyFeed(id: string, feed: LogFeed): void {
    if (feed.timer) clearTimeout(feed.timer);
    feed.timer = null;
    feed.closed = true;
    if (this.feeds.get(id) === feed) this.feeds.delete(id);
    const stop = feed.stop;
    feed.stop = null;
    stop?.();
  }

  private pushLines(id: string, feed: LogFeed, lines: string[]): void {
    if (feed.closed) return;
    feed.pending.push(...lines);
    feed.recent.push(...lines);
    if (feed.recent.length > TAIL) feed.recent.splice(0, feed.recent.length - TAIL);
    if (feed.pending.length >= BATCH_LINES) {
      this.flushFeed(id, feed);
    } else if (!feed.timer) {
      feed.timer = setTimeout(() => this.flushFeed(id, feed), BATCH_MS);
    }
  }

  private flushFeed(id: string, feed: LogFeed): void {
    if (feed.timer) clearTimeout(feed.timer);
    feed.timer = null;
    while (feed.pending.length) {
      const lines = feed.pending.splice(0, BATCH_LINES);
      for (const s of feed.sockets) this.send(s, { type: 'log', containerId: id, lines });
    }
  }

  /** Stops every log stream (app shutdown). */
  closeAll(): void {
    for (const [id, feed] of [...this.feeds]) this.destroyFeed(id, feed);
    this.subs.clear();
    this.deps.minecraft?.stopPolling();
    this.deps.world?.stopPolling();
  }
}
