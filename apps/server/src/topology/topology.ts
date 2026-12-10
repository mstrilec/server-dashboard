import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { ContainerSummary, Topology, TopologyNode } from '@sd/shared';

export const TopologyConfigSchema = z.object({
  host: z.object({ label: z.string() }),
  nodes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      side: z.enum(['left', 'right']),
      match: z
        .object({ project: z.string().optional(), kind: z.literal('minecraft').optional() })
        .optional(),
      static: z.object({ description: z.string() }).optional(),
      planned: z.literal(true).optional(),
    }),
  ),
});
export type TopologyConfig = z.infer<typeof TopologyConfigSchema>;

const DEFAULT_CONFIG: TopologyConfig = { host: { label: 'strlts-server' }, nodes: [] };

/** A missing file means defaults; unreadable JSON or a bad shape is a boot-time error. */
export async function loadTopologyConfig(path: string): Promise<TopologyConfig> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return structuredClone(DEFAULT_CONFIG);
    throw err;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Невалідний JSON у ${path}: ${(err as Error).message}`);
  }
  const parsed = TopologyConfigSchema.safeParse(json);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Невалідний конфіг топології ${path}:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

function statusOf(running: number, total: number): 'ok' | 'partial' | 'down' {
  if (running === total && total > 0) return 'ok';
  return running > 0 ? 'partial' : 'down';
}

function counted(
  list: ContainerSummary[],
): Pick<TopologyNode, 'running' | 'total' | 'containerIds'> {
  return {
    running: list.filter((c) => c.state === 'running').length,
    total: list.length,
    containerIds: list.map((c) => c.id),
  };
}

export function buildTopology(
  cfg: TopologyConfig,
  containers: ContainerSummary[],
  host: { os: string; uptimeSec: number },
): Topology {
  const visible = containers.filter((c) => !c.protected);
  const claimed = new Set<string>();
  const nodes: TopologyNode[] = [];

  for (const n of cfg.nodes) {
    const base = { id: n.id, label: n.label, side: n.side };
    if (n.static) {
      nodes.push({
        ...base,
        kind: 'static',
        status: 'static',
        running: 0,
        total: 0,
        description: n.static.description,
        containerIds: [],
      });
    } else if (n.planned) {
      nodes.push({
        ...base,
        kind: 'planned',
        status: 'planned',
        running: 0,
        total: 0,
        description: null,
        containerIds: [],
      });
    } else {
      const m = n.match;
      const list = visible.filter(
        (c) =>
          (m?.project !== undefined && c.project === m.project) || (m?.kind && c.kind === m.kind),
      );
      for (const c of list) claimed.add(c.id);
      const counts = counted(list);
      const isMc = m?.kind === 'minecraft';
      nodes.push({
        ...base,
        kind: isMc ? 'minecraft' : 'project',
        status: isMc
          ? counts.running > 0
            ? 'ok'
            : 'stopped'
          : statusOf(counts.running, counts.total),
        ...counts,
        description: null,
      });
    }
  }

  const groups = new Map<string, { id: string; label: string; list: ContainerSummary[] }>();
  for (const c of visible) {
    if (claimed.has(c.id)) continue;
    const id = c.project ? `project:${c.project}` : `container:${c.name}`;
    const g = groups.get(id) ?? { id, label: c.project ?? c.name, list: [] };
    g.list.push(c);
    groups.set(id, g);
  }
  for (const g of groups.values()) {
    const counts = counted(g.list);
    nodes.push({
      id: g.id,
      label: g.label,
      side: 'left',
      kind: 'project',
      status: statusOf(counts.running, counts.total),
      ...counts,
      description: null,
    });
  }

  return { host: { label: cfg.host.label, ...host }, nodes };
}
