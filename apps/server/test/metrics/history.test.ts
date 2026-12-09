import { describe, expect, it } from 'vitest';
import { MetricsHistory } from '../../src/metrics/history.js';

const pt = (at: number) => ({ at, cpu: 1, memUsedBytes: 2e9, tempC: null, rxBps: 3, txBps: 4 });

describe('MetricsHistory', () => {
  it('returns only points newer than the cutoff, ascending', () => {
    const h = new MetricsHistory(':memory:');
    h.record(pt(1000));
    h.record(pt(3000));
    h.record({ ...pt(2000), tempC: 40.5 });
    expect(h.since(1500).map((p) => p.at)).toEqual([2000, 3000]);
    expect(h.since(1500)[0]).toEqual({ ...pt(2000), tempC: 40.5 });
    h.close();
  });

  it('prunes old points', () => {
    const h = new MetricsHistory(':memory:');
    h.record(pt(1000));
    h.record(pt(2000));
    h.record(pt(3000));
    h.prune(2000);
    expect(h.since(0).map((p) => p.at)).toEqual([2000, 3000]);
    h.close();
  });
});
