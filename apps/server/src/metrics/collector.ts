import { readFile, statfs } from 'node:fs/promises';
import os from 'node:os';
import type { MetricsSnapshot } from '@sd/shared';
import si from 'systeminformation';

/** Thin wrapper over the host probes, so tests can inject fakes. */
export interface MetricsSource {
  cpu(): Promise<{ percent: number; model: string; cores: number }>;
  memory(): Promise<{ usedBytes: number; totalBytes: number }>;
  /** Rejects when the host filesystem is not readable. */
  disk(): Promise<DiskUsage>;
  temperature(): Promise<number | null>;
  network(): Promise<{ rxBytesPerSec: number; txBytesPerSec: number }>;
  uptimeSec(): number;
  osName(): Promise<string>;
}

export interface DiskUsage {
  totalBytes: number;
  usedBytes: number;
  /** Free space an unprivileged user can take (excludes the ext4 root reserve). */
  availBytes: number;
}

/** Same arithmetic as `df`: blocks reserved for root count as neither used nor available. */
export function diskFromStatfs(s: {
  blocks: number;
  bfree: number;
  bavail: number;
  bsize: number;
}): DiskUsage {
  return {
    totalBytes: s.blocks * s.bsize,
    usedBytes: (s.blocks - s.bfree) * s.bsize,
    availBytes: s.bavail * s.bsize,
  };
}

const VIRTUAL_IFACE = /^(lo|docker|veth|br-|pd-|mc-|tailscale)/;

function finiteOrNull(n: unknown): number | null {
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

export function createMetricsSource(hostRoot: string): MetricsSource {
  let cpuInfo: Promise<{ model: string; cores: number }> | undefined;
  const getCpuInfo = () => {
    cpuInfo ??= si
      .cpu()
      .then((c) => ({ model: `${c.manufacturer} ${c.brand}`.trim(), cores: c.cores }))
      .catch((err: unknown) => {
        cpuInfo = undefined; // don't cache a transient failure
        throw err;
      });
    return cpuInfo;
  };

  return {
    async cpu() {
      const [load, info] = await Promise.all([si.currentLoad(), getCpuInfo()]);
      return { percent: load.currentLoad, ...info };
    },
    async memory() {
      const m = await si.mem();
      return { usedBytes: m.total - m.available, totalBytes: m.total };
    },
    async disk() {
      // Only os-release is mounted from the host (not the whole root); a bind-mounted
      // file reports the filesystem it lives on, i.e. the host root. Missing (dev,
      // Windows) -> rejects -> disk: null.
      return diskFromStatfs(await statfs(`${hostRoot}/etc/os-release`));
    },
    async temperature() {
      return finiteOrNull((await si.cpuTemperature()).main);
    },
    async network() {
      const stats = await si.networkStats('*');
      let rx = 0;
      let tx = 0;
      for (const s of stats) {
        if (VIRTUAL_IFACE.test(s.iface)) continue;
        rx += finiteOrNull(s.rx_sec) ?? 0;
        tx += finiteOrNull(s.tx_sec) ?? 0;
      }
      return { rxBytesPerSec: rx, txBytesPerSec: tx };
    },
    uptimeSec: () => os.uptime(),
    async osName() {
      try {
        const text = await readFile(`${hostRoot}/etc/os-release`, 'utf8');
        const m = /^PRETTY_NAME=(.*)$/m.exec(text);
        return m?.[1]?.trim().replace(/^"|"$/g, '') || 'unknown';
      } catch {
        return 'unknown';
      }
    },
  };
}

export async function collectSnapshot(src: MetricsSource): Promise<MetricsSnapshot> {
  const [cpu, memory, disk, temperature, network, osName] = await Promise.all([
    src.cpu(),
    src.memory(),
    src.disk().catch(() => null),
    src.temperature().catch(() => null),
    src.network(),
    src.osName(),
  ]);
  return {
    at: Date.now(),
    cpu,
    memory,
    disk,
    temperatureC: finiteOrNull(temperature),
    network,
    uptimeSec: src.uptimeSec(),
    os: osName,
  };
}
