import fastifyWebsocket from '@fastify/websocket';
import { ClientMessageSchema, type Channel, type ServerMessage } from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import type WebSocket from 'ws';
import { isAllowedOrigin } from '../auth/origin.js';
import type { LogsDocker } from '../docker/client.js';
import type { ContainerService } from '../docker/containers.js';
import { streamLogs } from '../docker/logs.js';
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
  closed: boolean;
}

export class Hub {
  private readonly subs = new Map<WebSocket, Set<Channel>>();
  private readonly feeds = new Map<string, LogFeed>();

  constructor(private readonly deps: HubDeps) {}

  async register(app: FastifyInstance): Promise<void> {
    await app.register(fastifyWebsocket);
    const { containers, sampler, origins } = this.deps;

    const onSnapshot = (data: unknown) =>
      this.publish('metrics', { type: 'metrics', data } as ServerMessage);
    const onChange = (data: unknown) =>
      this.publish('containers', { type: 'containers', data } as ServerMessage);
    sampler.on('snapshot', onSnapshot);
    containers.on('change', onChange);
    app.addHook('onClose', async () => {
      sampler.off('snapshot', onSnapshot);
      containers.off('change', onChange);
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
    if (!mine || mine.has(channel)) return;

    if (channel === 'metrics') {
      mine.add(channel);
      const data = this.deps.sampler.latest();
      if (data) this.send(socket, { type: 'metrics', data });
    } else if (channel === 'containers') {
      mine.add(channel);
      const data = await this.deps.containers.list();
      this.send(socket, { type: 'containers', data });
    } else if (channel.startsWith('logs:')) {
      const id = channel.slice('logs:'.length);
      if (!(await this.deps.containers.get(id))) {
        this.send(socket, { type: 'error', message: 'Контейнер не знайдено' });
        return;
      }
      // The socket may have closed, or subscribed concurrently, while we were awaiting.
      if (!this.subs.has(socket) || mine.has(channel)) return;
      mine.add(channel);
      this.joinFeed(socket, id);
    } else {
      this.send(socket, { type: 'error', message: 'Невідоме повідомлення' });
    }
  }

  private unsubscribe(socket: WebSocket, channel: Channel): void {
    const mine = this.subs.get(socket);
    if (!mine?.delete(channel)) return;
    if (channel.startsWith('logs:')) this.leaveFeed(socket, channel.slice('logs:'.length));
  }

  private dropSocket(socket: WebSocket): void {
    const mine = this.subs.get(socket);
    if (!mine) return;
    this.subs.delete(socket);
    for (const channel of mine) {
      if (channel.startsWith('logs:')) this.leaveFeed(socket, channel.slice('logs:'.length));
    }
  }

  private joinFeed(socket: WebSocket, id: string): void {
    let feed = this.feeds.get(id);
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
    };
    feed = created;
    this.feeds.set(id, created);
    streamLogs(this.deps.docker, id, {
      tail: TAIL,
      onLines: (lines) => this.pushLines(id, created, lines),
      onEnd: () => {
        this.flushFeed(id, created);
        if (this.feeds.get(id) === created) this.feeds.delete(id);
        created.closed = true;
      },
    }).then(
      (stop) => {
        if (created.closed) stop();
        else created.stop = stop;
      },
      () => {
        const sockets = [...created.sockets];
        this.destroyFeed(id, created);
        for (const s of sockets) {
          this.subs.get(s)?.delete(`logs:${id}`);
          this.send(s, { type: 'error', message: 'Не вдалося отримати логи' });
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
  }
}
