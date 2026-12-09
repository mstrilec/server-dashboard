import type { ContainerSummary, Topology, TopologyNode } from '@sd/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { StatusSquare, type StatusTone } from '../../components/StatusSquare';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { useChannel } from '../../lib/ws';

export const TOPOLOGY_KEY = ['topology'] as const;

/**
 * `/api/topology`, refetched whenever a container appears, disappears or
 * changes state on the `containers` channel (memory-only updates are ignored).
 */
export function useTopology() {
  const queryClient = useQueryClient();
  const containers = useChannel<ContainerSummary[]>('containers');
  const signature = containers
    ?.map((c) => `${c.id}:${c.state}:${c.project}:${c.kind}:${c.protected}`)
    .join('|');

  useEffect(() => {
    if (signature === undefined) return;
    // The header and the Overview both call this hook: don't cancel each other's refetch.
    void queryClient.invalidateQueries({ queryKey: TOPOLOGY_KEY }, { cancelRefetch: false });
  }, [signature, queryClient]);

  return useQuery({ queryKey: TOPOLOGY_KEY, queryFn: () => api<Topology>('/api/topology') });
}

/** 1 контейнер, 3 контейнери, 5 контейнерів. */
export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}

export function nodeStatusText(node: TopologyNode): string {
  switch (node.status) {
    case 'ok':
      return node.total === 1
        ? 'Працює'
        : `${node.total} ${plural(node.total, 'контейнер', 'контейнери', 'контейнерів')}, усі працюють`;
    case 'partial':
      return `${plural(node.running, 'Працює', 'Працюють', 'Працюють')} ${node.running} з ${node.total}`;
    case 'down':
      return 'Не працює';
    case 'stopped':
      return 'Зупинений';
    case 'planned':
      return 'заплановано';
    case 'static':
      return node.description ?? '';
  }
}

/** Square next to a node name; planned nodes have none. */
export function nodeTone(node: TopologyNode): StatusTone | null {
  switch (node.status) {
    case 'ok':
    case 'static':
      return 'ok';
    case 'stopped':
      return 'off';
    case 'partial':
    case 'down':
      return 'bad';
    case 'planned':
      return null;
  }
}

const isBroken = (n: TopologyNode) =>
  n.status === 'partial' || n.status === 'down' || n.status === 'stopped';

/**
 * Header status line. A single deliberately stopped service (Minecraft) is not
 * alarming, so it keeps the calm tone; anything that fell over turns red.
 */
export function statusLine(topology: Topology): { text: string; tone: 'ok' | 'bad' } {
  const broken = topology.nodes.filter(isBroken);
  if (broken.length === 0) return { text: 'Усе працює', tone: 'ok' };
  if (broken.length === 1) {
    const [only] = broken as [TopologyNode];
    return {
      text: `Усе працює, крім ${only.label}`,
      tone: only.status === 'stopped' ? 'ok' : 'bad',
    };
  }
  return { text: `Не працює: ${broken.map((n) => n.label).join(', ')}`, tone: 'bad' };
}

export function HeaderStatus({ topology }: { topology: Topology }) {
  const { text, tone } = statusLine(topology);
  return (
    <>
      <StatusSquare tone={tone} />
      <span title={text} className={cn('truncate', tone === 'ok' ? 'text-moss' : 'text-red-text')}>
        {text}
      </span>
    </>
  );
}
