import { EventEmitter } from 'node:events';
import type { ContainerAction, ContainerState, ContainerSummary } from '@sd/shared';
import type { DockerLike } from './client.js';
import { dockerCall } from './errors.js';

export class ProtectedContainerError extends Error {
  constructor() {
    super('Цей контейнер можна лише перезапустити');
    this.name = 'ProtectedContainerError';
  }
}

export class ContainerNotFoundError extends Error {
  constructor() {
    super('Контейнер не знайдено');
    this.name = 'ContainerNotFoundError';
  }
}

const STATES: readonly string[] = ['running', 'exited', 'restarting', 'paused', 'created', 'dead'];
const STATS_INTERVAL_MS = 10_000;
const RESUBSCRIBE_DELAY_MS = 5_000;
const CHANGE_DELAY_MS = 300;
const STATE_EVENTS = [
  'start',
  'stop',
  'die',
  'destroy',
  'create',
  'rename',
  'pause',
  'unpause',
  'health_status',
];
const NEVER_STARTED = '0001-01-01T00:00:00Z';

export interface ContainerServiceOptions {
  statsIntervalMs?: number;
  resubscribeDelayMs?: number;
  changeDelayMs?: number;
  logger?: { warn(obj: unknown, msg: string): void };
}

export class ContainerService extends EventEmitter {
  private readonly memory = new Map<string, number | null>();
  private readonly memoryLimit = new Map<string, number | null>();
  private statsTimer: NodeJS.Timeout | null = null;
  private resubTimer: NodeJS.Timeout | null = null;
  private stream: NodeJS.ReadableStream | null = null;
  private changeTimer: NodeJS.Timeout | null = null;
  private emitting = false;
  private emitAgain = false;
  private watching = false;

  constructor(
    private readonly docker: DockerLike,
    private readonly opts: ContainerServiceOptions = {},
  ) {
    super();
  }

  /** Throws DockerUnavailableError when the socket-proxy cannot be reached. */
  async list(): Promise<ContainerSummary[]> {
    const infos = await dockerCall(() => this.docker.listContainers({ all: true }));
    const live = new Set(infos.map((i) => i.Id));
    for (const id of this.memory.keys()) if (!live.has(id)) this.memory.delete(id);
    for (const id of this.memoryLimit.keys()) if (!live.has(id)) this.memoryLimit.delete(id);
    return Promise.all(
      infos.map(async (info) => {
        const details = await this.docker
          .getContainer(info.Id)
          .inspect()
          .catch(() => null);
        return this.toSummary(info, details);
      }),
    );
  }

  private toSummary(
    info: Awaited<ReturnType<DockerLike['listContainers']>>[number],
    details: Awaited<ReturnType<ReturnType<DockerLike['getContainer']>['inspect']>> | null,
  ): ContainerSummary {
    const labels = info.Labels ?? {};
    const startedAt = details?.State?.StartedAt;
    return {
      id: info.Id,
      name: (info.Names[0] ?? info.Id).replace(/^\//, ''),
      project: labels['com.docker.compose.project'] ?? null,
      service: labels['com.docker.compose.service'] ?? null,
      state: (STATES.includes(info.State) ? info.State : 'dead') as ContainerState,
      status: info.Status,
      startedAt: startedAt && startedAt !== NEVER_STARTED ? startedAt : null,
      exitCode: details?.State?.ExitCode ?? null,
      memoryBytes: info.State === 'running' ? (this.memory.get(info.Id) ?? null) : null,
      protected: labels['dashboard.protected'] === 'true',
      kind: labels['dashboard.kind'] === 'minecraft' ? 'minecraft' : null,
    };
  }

  /** Memory limit (bytes) from the last stats refresh; null when unknown. */
  memoryLimitBytes(id: string): number | null {
    return this.memoryLimit.get(id) ?? null;
  }

  async get(id: string): Promise<ContainerSummary | null> {
    return (await this.list()).find((c) => c.id === id) ?? null;
  }

  async findByKind(kind: 'minecraft'): Promise<ContainerSummary | null> {
    return (await this.list()).find((c) => c.kind === kind) ?? null;
  }

  async act(
    id: string,
    action: ContainerAction,
    opts: { timeoutSec?: number } = {},
  ): Promise<void> {
    // One listing, no per-container inspect: only labels and ids are needed here.
    const infos = await dockerCall(() => this.docker.listContainers({ all: true }));
    const info = infos.find((i) => i.Id === id);
    if (!info) throw new ContainerNotFoundError();
    const c = this.toSummary(info, null);
    if (c.protected && action === 'stop') throw new ProtectedContainerError();
    const handle = this.docker.getContainer(c.id);
    const t = opts.timeoutSec === undefined ? undefined : { t: opts.timeoutSec };
    try {
      await dockerCall(async () => {
        if (action === 'start') await handle.start();
        else if (action === 'stop') await handle.stop(t);
        else await handle.restart(t);
      });
    } catch (err) {
      // Docker answers 304 when the container is already in the requested state.
      if ((err as { statusCode?: number }).statusCode === 304) return;
      if ((err as { statusCode?: number }).statusCode === 404) throw new ContainerNotFoundError();
      throw err;
    }
  }

  watch(): void {
    if (this.watching) return;
    this.watching = true;
    this.subscribe();
    this.statsTimer = setInterval(
      () => void this.refreshMemory(),
      this.opts.statsIntervalMs ?? STATS_INTERVAL_MS,
    );
    this.statsTimer.unref();
    void this.refreshMemory();
  }

  unwatch(): void {
    this.watching = false;
    if (this.statsTimer) clearInterval(this.statsTimer);
    if (this.resubTimer) clearTimeout(this.resubTimer);
    if (this.changeTimer) clearTimeout(this.changeTimer);
    this.changeTimer = null;
    this.statsTimer = null;
    this.resubTimer = null;
    this.dropStream();
  }

  private dropStream(): void {
    const s = this.stream as (NodeJS.ReadableStream & { destroy?: () => void }) | null;
    this.stream = null;
    s?.removeAllListeners();
    s?.on('error', () => undefined);
    s?.destroy?.();
  }

  private subscribe(): void {
    this.docker
      .getEvents({ filters: { type: ['container'], event: STATE_EVENTS } })
      .then((stream) => {
        if (!this.watching) {
          (stream as { destroy?: () => void }).destroy?.();
          return;
        }
        this.stream = stream;
        stream.on('data', () => this.requestChange());
        stream.on('error', (err) => this.resubscribe(err));
        stream.on('end', () => this.resubscribe(new Error('docker event stream ended')));
        stream.on('close', () => this.resubscribe(new Error('docker event stream closed')));
      })
      .catch((err: unknown) => this.resubscribe(err));
  }

  private resubscribe(err: unknown): void {
    if (!this.watching || this.resubTimer) return;
    this.opts.logger?.warn({ err }, 'docker events unavailable, retrying');
    this.dropStream();
    this.resubTimer = setTimeout(() => {
      this.resubTimer = null;
      if (this.watching) this.subscribe();
    }, this.opts.resubscribeDelayMs ?? RESUBSCRIBE_DELAY_MS);
    this.resubTimer.unref();
  }

  private async refreshMemory(): Promise<void> {
    try {
      const infos = await this.docker.listContainers({ all: false });
      await Promise.all(
        infos.map(async (info) => {
          try {
            const s = await this.docker.getContainer(info.Id).stats({ stream: false });
            const usage = s.memory_stats?.usage;
            this.memory.set(
              info.Id,
              usage === undefined ? null : usage - (s.memory_stats?.stats?.inactive_file ?? 0),
            );
            this.memoryLimit.set(info.Id, s.memory_stats?.limit ?? null);
          } catch {
            // Container vanished between list and stats.
            this.memory.delete(info.Id);
            this.memoryLimit.delete(info.Id);
          }
        }),
      );
      this.requestChange();
    } catch (err) {
      this.opts.logger?.warn({ err }, 'docker stats refresh failed');
    }
  }

  /** Coalesces bursts: one listing after a short quiet delay, never two in flight. */
  private requestChange(): void {
    if (this.emitting) {
      this.emitAgain = true;
      return;
    }
    if (this.changeTimer || !this.watching) return;
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      void this.emitChange();
    }, this.opts.changeDelayMs ?? CHANGE_DELAY_MS);
    this.changeTimer.unref();
  }

  private async emitChange(): Promise<void> {
    if (this.listenerCount('change') === 0) return;
    this.emitting = true;
    try {
      this.emit('change', await this.list());
    } catch (err) {
      this.opts.logger?.warn({ err }, 'docker list failed');
    } finally {
      this.emitting = false;
      if (this.emitAgain) {
        this.emitAgain = false;
        this.requestChange();
      }
    }
  }
}
