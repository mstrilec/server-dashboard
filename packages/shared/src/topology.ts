import { z } from 'zod';

export const TopologyNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  side: z.enum(['left', 'right']),
  kind: z.enum(['project', 'minecraft', 'static', 'planned']),
  status: z.enum(['ok', 'partial', 'down', 'stopped', 'static', 'planned']),
  running: z.number(),
  total: z.number(),
  description: z.string().nullable(),
  containerIds: z.array(z.string()),
});
export type TopologyNode = z.infer<typeof TopologyNodeSchema>;

export const TopologySchema = z.object({
  host: z.object({ label: z.string(), os: z.string(), uptimeSec: z.number() }),
  nodes: z.array(TopologyNodeSchema),
});
export type Topology = z.infer<typeof TopologySchema>;
