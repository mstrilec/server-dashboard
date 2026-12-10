import type { ContainerSummary } from '@sd/shared';

/** The slice of a one-shot Docker stats response that CPU and network math needs. */
export interface DockerStatsLike {
  cpu_stats?: {
    cpu_usage?: { total_usage?: number; percpu_usage?: number[] };
    system_cpu_usage?: number;
    online_cpus?: number;
  };
  precpu_stats?: {
    cpu_usage?: { total_usage?: number };
    system_cpu_usage?: number;
  };
  networks?: Record<string, { rx_bytes?: number; tx_bytes?: number }>;
}

/** CPU use in percent of one core times the core count; null when it cannot be derived. */
export function cpuPercent(s: DockerStatsLike): number | null {
  const cur = s.cpu_stats;
  const pre = s.precpu_stats;
  const total = cur?.cpu_usage?.total_usage;
  const preTotal = pre?.cpu_usage?.total_usage;
  const system = cur?.system_cpu_usage;
  const preSystem = pre?.system_cpu_usage;
  if (
    total === undefined ||
    preTotal === undefined ||
    system === undefined ||
    preSystem === undefined
  ) {
    return null;
  }
  const dSystem = system - preSystem;
  if (dSystem <= 0) return null;
  const cpus = cur?.online_cpus ?? cur?.cpu_usage?.percpu_usage?.length;
  if (!cpus) return null;
  return ((total - preTotal) / dSystem) * cpus * 100;
}

/** Cumulative bytes over all interfaces; null for host-network containers. */
export function netTotals(s: DockerStatsLike): { rx: number; tx: number } | null {
  if (!s.networks) return null;
  let rx = 0;
  let tx = 0;
  for (const n of Object.values(s.networks)) {
    rx += n.rx_bytes ?? 0;
    tx += n.tx_bytes ?? 0;
  }
  return { rx, tx };
}

/** `pokedrop-prod/web` for compose containers, the bare container name otherwise. */
export function containerKey(c: Pick<ContainerSummary, 'project' | 'service' | 'name'>): string {
  return c.project && c.service ? `${c.project}/${c.service}` : c.name;
}
