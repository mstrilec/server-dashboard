import { EventEmitter } from 'node:events';
import type { ContainerAction, ContainerState, ContainerSummary } from '@sd/shared';
import type { DockerLike } from './client.js';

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
const NEVER_STARTED = '0001-01-01T00:00:00Z';

export interface ContainerServiceOptions {
  statsIntervalMs?: number;
  resubscribeDelayMs?: number;
  logger?: { warn(obj: unknown, msg: string): void };
}

export class ContainerService extends EventEmitter {
  private readonly memory = new Map<string, number | null>();
  private statsTimer: NodeJS.Timeout | null = null;
  private resubTimer: NodeJS.Timeout | null = null;
  private stream: NodeJS.ReadableStream | null = null;
  private watching = false;

  constructor(
    private readonly docker: DockerLike,
    private readonly opts: ContainerServiceOptions = {},
  ) {
    super();
  }

  async list(): Promise<ContainerSummary[]> {
    const infos = await this.docker.listContainers({ all: true });
    const live = new Set(infos.map((i) => i.Id));
    for (const id of this.memory.keys()) if (!live.has(id)) this.memory.delete(id);
    return Promise.all(
      infos.map(async (info): Promise<ContainerSummary> => {
        const details = await this.docker
          .getContainer(info.Id)
          .inspect()
          .catch(() => null);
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
      }),
    );
  }

  async get(id: string): Promise<ContainerSummary | null> {
    if (!id) return null;
    const all = await this.list();
    return all.find((c) => c.id === id) ?? all.find((c) => c.id.startsWith(id)) ?? null;
  }

  async findByKind(kind: 'minecraft'): Promise<ContainerSummary | null> {
    return (await this.list()).find((c) => c.kind === kind) ?? null;
  }

  async act(
    id: string,
    action: ContainerAction,
    opts: { timeoutSec?: number } = {},
  ): Promise<void> {
    const c = await this.get(id);
    if (!c) throw new ContainerNotFoundError();
    if (c.protected && action === 'stop') throw new ProtectedContainerError();
    const handle = this.docker.getContainer(c.id);
    const t = opts.timeoutSec === undefined ? undefined : { t: opts.timeoutSec };
    try {
      if (action === 'start') await handle.start();
      else if (action === 'stop') await handle.stop(t);
      else await handle.restart(t);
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
      .getEvents({ filters: { type: ['container'] } })
      .then((stream) => {
        if (!this.watching) {
          (stream as { destroy?: () => void }).destroy?.();
          return;
        }
        this.stream = stream;
        stream.on('data', () => void this.emitChange());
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
          } catch {
            // Container vanished between list and stats.
            this.memory.delete(info.Id);
          }
        }),
      );
      await this.emitChange();
    } catch (err) {
      this.opts.logger?.warn({ err }, 'docker stats refresh failed');
    }
  }

  private async emitChange(): Promise<void> {
    if (this.listenerCount('change') === 0) return;
    try {
      this.emit('change', await this.list());
    } catch (err) {
      this.opts.logger?.warn({ err }, 'docker list failed');
    }
  }
}
