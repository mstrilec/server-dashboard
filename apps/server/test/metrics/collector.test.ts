import { describe, expect, it } from 'vitest';
import {
  collectSnapshot,
  diskFromStatfs,
  type MetricsSource,
} from '../../src/metrics/collector.js';

const fake = (over: Partial<MetricsSource> = {}): MetricsSource => ({
  cpu: async () => ({ percent: 7.2, model: 'Test CPU', cores: 8 }),
  memory: async () => ({ usedBytes: 2.4e9, totalBytes: 31e9 }),
  disk: async () => ({ totalBytes: 232e9, usedBytes: 71e9, availBytes: 149e9 }),
  temperature: async () => 34.9,
  network: async () => ({ rxBytesPerSec: 100, txBytesPerSec: 50 }),
  uptimeSec: () => 1234,
  osName: async () => 'Ubuntu 24.04',
  ...over,
});

describe('collectSnapshot', () => {
  it('assembles a snapshot from the source', async () => {
    const s = await collectSnapshot(fake());
    expect(s.cpu).toEqual({ percent: 7.2, model: 'Test CPU', cores: 8 });
    expect(s.memory).toEqual({ usedBytes: 2.4e9, totalBytes: 31e9 });
    expect(s.disk).toEqual({ totalBytes: 232e9, usedBytes: 71e9, availBytes: 149e9 });
    expect(s.temperatureC).toBe(34.9);
    expect(s.network).toEqual({ rxBytesPerSec: 100, txBytesPerSec: 50 });
    expect(s.uptimeSec).toBe(1234);
    expect(s.os).toBe('Ubuntu 24.04');
    expect(typeof s.at).toBe('number');
  });

  it('degrades to null temperature and disk when unavailable', async () => {
    const s = await collectSnapshot(
      fake({
        temperature: async () => null,
        disk: async () => {
          throw new Error('ENOENT');
        },
      }),
    );
    expect(s.temperatureC).toBeNull();
    expect(s.disk).toBeNull();
    expect(s.cpu.percent).toBe(7.2);
    expect(s.os).toBe('Ubuntu 24.04');
  });
});

describe('diskFromStatfs', () => {
  it('counts used like df: reserved blocks are neither used nor available', () => {
    // 1000 blocks of 4 KiB: 600 free, of which 50 reserved for root (bavail 550).
    const d = diskFromStatfs({ blocks: 1000, bfree: 600, bavail: 550, bsize: 4096 });
    expect(d).toEqual({ totalBytes: 1000 * 4096, usedBytes: 400 * 4096, availBytes: 550 * 4096 });
  });
});
