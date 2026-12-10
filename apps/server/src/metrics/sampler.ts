import { EventEmitter } from 'node:events';
import type { MetricsPoint, MetricsSnapshot } from '@sd/shared';
import { collectSnapshot, type MetricsSource } from './collector.js';
import type { MetricsHistory } from './history.js';

export interface SamplerOptions {
  liveMs?: number;
  pointMs?: number;
  retentionMs?: number;
  logger?: { warn: (obj: unknown, msg?: string) => void };
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export class MetricsSampler extends EventEmitter {
  private readonly liveMs: number;
  private readonly pointMs: number;
  private readonly retentionMs: number;
  private readonly logger?: SamplerOptions['logger'];
  private timers: NodeJS.Timeout[] = [];
  private buffer: MetricsSnapshot[] = [];
  private last: MetricsSnapshot | null = null;
  private busy = false;

  constructor(
    private readonly src: MetricsSource,
    private readonly history: MetricsHistory,
    opts: SamplerOptions = {},
  ) {
    super();
    this.liveMs = opts.liveMs ?? 2000;
    this.pointMs = opts.pointMs ?? 60_000;
    this.retentionMs = opts.retentionMs ?? 86_400_000;
    this.logger = opts.logger;
  }

  start(): void {
    if (this.timers.length > 0) return;
    this.timers = [
      setInterval(() => void this.sample(), this.liveMs),
      setInterval(() => this.flush(), this.pointMs),
    ];
  }

  stop(): void {
    this.timers.forEach(clearInterval);
    this.timers = [];
  }

  latest(): MetricsSnapshot | null {
    return this.last;
  }

  private async sample(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const snap = await collectSnapshot(this.src);
      this.last = snap;
      this.buffer.push(snap);
      this.emit('snapshot', snap);
    } catch (err) {
      this.logger?.warn({ err }, 'metrics collection failed; sample skipped');
    } finally {
      this.busy = false;
    }
  }

  private flush(): void {
    const snaps = this.buffer;
    this.buffer = [];
    try {
      if (snaps.length > 0) {
        const temps = snaps.flatMap((s) => (s.temperatureC === null ? [] : [s.temperatureC]));
        const point: MetricsPoint = {
          at: Date.now(),
          cpu: avg(snaps.map((s) => s.cpu.percent)),
          memUsedBytes: avg(snaps.map((s) => s.memory.usedBytes)),
          tempC: temps.length > 0 ? avg(temps) : null,
          rxBps: avg(snaps.map((s) => s.network.rxBytesPerSec)),
          txBps: avg(snaps.map((s) => s.network.txBytesPerSec)),
        };
        this.history.record(point);
      }
      this.history.prune(Date.now() - this.retentionMs);
    } catch (err) {
      this.logger?.warn({ err }, 'failed to persist metrics point');
    }
  }
}
