import { describe, expect, it, vi } from 'vitest';

const cpu = vi.fn();
const currentLoad = vi.fn();
vi.mock('systeminformation', () => ({ default: { cpu, currentLoad } }));

describe('createMetricsSource cpu()', () => {
  it('recovers after a transient si.cpu() failure', async () => {
    const { createMetricsSource } = await import('../../src/metrics/collector.js');
    currentLoad.mockResolvedValue({ currentLoad: 12 });
    cpu.mockRejectedValueOnce(new Error('transient')).mockResolvedValueOnce({
      manufacturer: 'AMD',
      brand: 'Ryzen',
      cores: 6,
    });
    const src = createMetricsSource('/host');
    await expect(src.cpu()).rejects.toThrow('transient');
    await expect(src.cpu()).resolves.toEqual({ percent: 12, model: 'AMD Ryzen', cores: 6 });
    await src.cpu();
    expect(cpu).toHaveBeenCalledTimes(2);
  });
});
