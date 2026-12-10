import { EventEmitter } from 'node:events';
import type { ContainerAction, ContainerState, ContainerSummary } from '@sd/shared';
import type { DockerLike } from './client.js';
import type { ContainerHistory } from './container-history.js';
import { dockerCall } from './errors.js';
import { containerKey, cpuPercent, netTotals } from './stats.js';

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
const HISTORY_INTERVAL_MS = 60_000;
const HISTORY_RETENTION_MS = 86_400_000;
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
  /** Where minute averages go; without it no history is kept. */
  history?: ContainerHistory;
  historyIntervalMs?: number;
}

interface Accumulator {
  label: string;
  cpu: number[];
  mem: number[];
  rx: number[];
  tx: number[];
}

const mean = (xs: number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;

export class ContainerService extends EventEmitter {
  private readonly memory = new Map<string, number | null>();
  private readonly memoryLimit = new Map<string, number | null>();
  private readonly cpu = new Map<string, number | null>();
  private readonly rates = new Map<string, { rx: number | null; tx: number | null }>();
  private readonly lastNet = new Map<string, { rx: number; tx: number; atMs: number }>();
  private readonly pending = new Map<string, Accumulator>();
  private statsTimer: NodeJS.Timeout | null = null;
  private historyTimer: NodeJS.Timeout | null = null;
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
    for (const id of [...this.cpu.keys(), ...this.lastNet.keys()]) {
      if (!live.has(id)) this.forgetLoad(id);
    }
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
    const running = info.State === 'running';
    return {
      id: info.Id,
      name: (info.Names[0] ?? info.Id).replace(/^\//, ''),
      project: labels['com.docker.compose.project'] ?? null,
      service: labels['com.docker.compose.service'] ?? null,
      state: (STATES.includes(info.State) ? info.State : 'dead') as ContainerState,
      status: info.Status,
      startedAt: startedAt && startedAt !== NEVER_STARTED ? startedAt : null,
      exitCode: details?.State?.ExitCode ?? null,
      memoryBytes: running ? (this.memory.get(info.Id) ?? null) : null,
      cpuPercent: running ? (this.cpu.get(info.Id) ?? null) : null,
      rxBps: running ? (this.rates.get(info.Id)?.rx ?? null) : null,
      txBps: running ? (this.rates.get(info.Id)?.tx ?? null) : null,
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
      () => void this.refreshStats(),
      this.opts.statsIntervalMs ?? STATS_INTERVAL_MS,
    );
    this.statsTimer.unref();
    if (this.opts.history) {
      this.historyTimer = setInterval(
        () => this.flushHistory(),
        this.opts.historyIntervalMs ?? HISTORY_INTERVAL_MS,
      );
      this.historyTimer.unref();
    }
    void this.refreshStats();
  }

  unwatch(): void {
    this.watching = false;
    if (this.statsTimer) clearInterval(this.statsTimer);
    if (this.historyTimer) clearInterval(this.historyTimer);
    this.historyTimer = null;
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

  private forgetLoad(id: string): void {
    this.cpu.delete(id);
    this.rates.delete(id);
    this.lastNet.delete(id);
  }

  private async refreshStats(): Promise<void> {
    try {
      const infos = await this.docker.listContainers({ all: false });
      await Promise.all(
        infos.map(async (info) => {
          try {
            const s = await this.docker.getContainer(info.Id).stats({ stream: false });
            const usage = s.memory_stats?.usage;
            const memory =
              usage === undefined ? null : usage - (s.memory_stats?.stats?.inactive_file ?? 0);
            this.memory.set(info.Id, memory);
            this.memoryLimit.set(info.Id, s.memory_stats?.limit ?? null);
            const cpu = cpuPercent(s);
            this.cpu.set(info.Id, cpu);
            const rates = this.netRates(info.Id, netTotals(s));
            this.rates.set(info.Id, rates);
            this.accumulate(info, { cpu, memory, ...rates });
          } catch {
            // Container vanished between list and stats.
            this.memory.delete(info.Id);
            this.memoryLimit.delete(info.Id);
            this.forgetLoad(info.Id);
          }
        }),
      );
      this.requestChange();
    } catch (err) {
      this.opts.logger?.warn({ err }, 'docker stats refresh failed');
    }
  }

  /** Bytes per second since the previous refresh; null on the first sample, host network or a counter reset. */
  private netRates(
    id: string,
    totals: { rx: number; tx: number } | null,
  ): { rx: number | null; tx: number | null } {
    const prev = this.lastNet.get(id);
    if (!totals) {
      this.lastNet.delete(id);
      return { rx: null, tx: null };
    }
    const atMs = Date.now();
    this.lastNet.set(id, { ...totals, atMs });
    const dt = prev ? (atMs - prev.atMs) / 1000 : 0;
    if (!prev || dt <= 0) return { rx: null, tx: null };
    const rate = (now: number, before: number): number | null =>
      now < before ? null : (now - before) / dt;
    return { rx: rate(totals.rx, prev.rx), tx: rate(totals.tx, prev.tx) };
  }

  private accumulate(
    info: Awaited<ReturnType<DockerLike['listContainers']>>[number],
    sample: { cpu: number | null; memory: number | null; rx: number | null; tx: number | null },
  ): void {
    if (!this.opts.history) return;
    const c = this.toSummary(info, null);
    const key = containerKey(c);
    let acc = this.pending.get(key);
    if (!acc) {
      acc = { label: c.service ?? c.name, cpu: [], mem: [], rx: [], tx: [] };
      this.pending.set(key, acc);
    }
    if (sample.cpu !== null) acc.cpu.push(sample.cpu);
    if (sample.memory !== null) acc.mem.push(sample.memory);
    if (sample.rx !== null) acc.rx.push(sample.rx);
    if (sample.tx !== null) acc.tx.push(sample.tx);
  }

  /** Writes the average of the samples gathered since the last write, then trims old rows. */
  private flushHistory(): void {
    const history = this.opts.history;
    if (!history) return;
    const rows = [...this.pending].map(([key, a]) => ({
      key,
      label: a.label,
      cpu: mean(a.cpu),
      memBytes: mean(a.mem),
      rxBps: mean(a.rx),
      txBps: mean(a.tx),
    }));
    this.pending.clear();
    try {
      const now = Date.now();
      if (rows.length > 0) history.record(now, rows);
      history.prune(now - HISTORY_RETENTION_MS);
    } catch (err) {
      this.opts.logger?.warn({ err }, 'container history write failed');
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
