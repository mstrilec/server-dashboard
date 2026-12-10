import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MetricsSnapshot } from '@sd/shared';
import { MetricsHistory } from '../../src/metrics/history.js';
import { MetricsSampler } from '../../src/metrics/sampler.js';
import type { MetricsSource } from '../../src/metrics/collector.js';

function source(cpuFn: () => number): MetricsSource {
  return {
    cpu: async () => ({ percent: cpuFn(), model: 'm', cores: 4 }),
    memory: async () => ({ usedBytes: 1e9, totalBytes: 8e9 }),
    disk: async () => ({ totalBytes: 10, usedBytes: 5, availBytes: 4 }),
    temperature: async () => 30,
    network: async () => ({ rxBytesPerSec: 10, txBytesPerSec: 20 }),
    uptimeSec: () => 1,
    osName: async () => 'x',
  };
}

describe('MetricsSampler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  it('writes the average of accumulated snapshots every pointMs', async () => {
    let n = 0;
    const history = new MetricsHistory(':memory:');
    const sampler = new MetricsSampler(
      source(() => ++n),
      history,
    );
    const seen: MetricsSnapshot[] = [];
    sampler.on('snapshot', (s: MetricsSnapshot) => seen.push(s));
    sampler.start();
    await vi.advanceTimersByTimeAsync(60_000);
    sampler.stop();
    expect(seen).toHaveLength(30);
    expect(sampler.latest()?.cpu.percent).toBe(30);
    const points = history.since(0);
    expect(points).toHaveLength(1);
    expect(points[0]!.cpu).toBeCloseTo(15.5);
    expect(points[0]!.memUsedBytes).toBe(1e9);
    expect(points[0]!.tempC).toBe(30);
    history.close();
  });

  it('skips failed collections and averages only what was collected', async () => {
    let n = 0;
    const history = new MetricsHistory(':memory:');
    const warn = vi.fn();
    const sampler = new MetricsSampler(
      source(() => {
        n++;
        if (n % 2 === 0) throw new Error('boom');
        return 10;
      }),
      history,
      { logger: { warn } },
    );
    sampler.start();
    await vi.advanceTimersByTimeAsync(60_000);
    sampler.stop();
    expect(warn).toHaveBeenCalled();
    const points = history.since(0);
    expect(points).toHaveLength(1);
    expect(points[0]!.cpu).toBe(10);
    history.close();
  });

  it('writes nothing when no snapshot was collected in the window', async () => {
    const history = new MetricsHistory(':memory:');
    const sampler = new MetricsSampler(
      source(() => {
        throw new Error('down');
      }),
      history,
      { logger: { warn: () => {} } },
    );
    sampler.start();
    await vi.advanceTimersByTimeAsync(60_000);
    sampler.stop();
    expect(history.since(0)).toHaveLength(0);
    expect(sampler.latest()).toBeNull();
    history.close();
  });

  it('prunes points older than retention', async () => {
    const history = new MetricsHistory(':memory:');
    history.record({ at: 1, cpu: 1, memUsedBytes: 1, tempC: null, rxBps: 0, txBps: 0 });
    const sampler = new MetricsSampler(
      source(() => 5),
      history,
      { retentionMs: 100_000 },
    );
    sampler.start();
    await vi.advanceTimersByTimeAsync(60_000);
    sampler.stop();
    expect(history.since(0).map((p) => p.at)).toEqual([1_060_000]);
    history.close();
  });
});
