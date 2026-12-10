import { describe, expect, it } from 'vitest';
import { containerKey, cpuPercent, netTotals } from '../../src/docker/stats.js';

describe('cpuPercent', () => {
  const sample = {
    cpu_stats: {
      cpu_usage: { total_usage: 2.4e9 },
      system_cpu_usage: 1.012e12,
      online_cpus: 6,
    },
    precpu_stats: { cpu_usage: { total_usage: 2e9 }, system_cpu_usage: 1e12 },
  };

  it('scales the usage delta by the system delta and the core count', () => {
    expect(cpuPercent(sample)).toBeCloseTo(20, 6);
  });

  it('is null without a previous system sample', () => {
    expect(cpuPercent({ ...sample, precpu_stats: { cpu_usage: { total_usage: 2e9 } } })).toBeNull();
  });

  it('is null when the system delta is not positive', () => {
    expect(
      cpuPercent({
        ...sample,
        precpu_stats: { cpu_usage: { total_usage: 2e9 }, system_cpu_usage: 2e12 },
      }),
    ).toBeNull();
  });

  it('falls back to percpu_usage length, else null', () => {
    const cur = {
      cpu_usage: { total_usage: 2.4e9, percpu_usage: [1, 1, 1, 1, 1, 1] },
      system_cpu_usage: 1.012e12,
    };
    expect(cpuPercent({ ...sample, cpu_stats: cur })).toBeCloseTo(20, 6);
    expect(
      cpuPercent({ ...sample, cpu_stats: { ...cur, cpu_usage: { total_usage: 2.4e9 } } }),
    ).toBeNull();
  });
});

describe('netTotals', () => {
  it('sums every interface', () => {
    expect(
      netTotals({
        networks: {
          eth0: { rx_bytes: 100, tx_bytes: 10 },
          eth1: { rx_bytes: 50, tx_bytes: 5 },
        },
      }),
    ).toEqual({ rx: 150, tx: 15 });
  });

  it('is null without networks (host mode)', () => {
    expect(netTotals({})).toBeNull();
  });
});

describe('containerKey', () => {
  it('joins project and service, or uses the plain name', () => {
    expect(
      containerKey({ project: 'pokedrop-prod', service: 'web', name: 'pokedrop-prod-web-1' }),
    ).toBe('pokedrop-prod/web');
    expect(containerKey({ project: null, service: null, name: 'mc' })).toBe('mc');
  });
});
