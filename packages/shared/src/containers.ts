import { z } from 'zod';

export const ContainerStateSchema = z.enum([
  'running',
  'exited',
  'restarting',
  'paused',
  'created',
  'dead',
]);
export type ContainerState = z.infer<typeof ContainerStateSchema>;

export const ContainerSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  project: z.string().nullable(),
  service: z.string().nullable(),
  state: ContainerStateSchema,
  status: z.string(),
  startedAt: z.string().nullable(),
  exitCode: z.number().nullable(),
  memoryBytes: z.number().nullable(),
  cpuPercent: z.number().nullable(),
  rxBps: z.number().nullable(),
  txBps: z.number().nullable(),
  protected: z.boolean(),
  kind: z.literal('minecraft').nullable(),
});
export type ContainerSummary = z.infer<typeof ContainerSummarySchema>;

export const ContainerPointSchema = z.object({
  at: z.number(),
  cpu: z.number().nullable(),
  memBytes: z.number().nullable(),
  rxBps: z.number().nullable(),
  txBps: z.number().nullable(),
});
export type ContainerPoint = z.infer<typeof ContainerPointSchema>;

export const ContainerSeriesSchema = z.object({
  key: z.string(),
  label: z.string(),
  points: z.array(ContainerPointSchema),
});
export type ContainerSeries = z.infer<typeof ContainerSeriesSchema>;

/** `pokedrop-prod/web` for compose containers, the bare container name otherwise. */
export function containerKey(c: Pick<ContainerSummary, 'project' | 'service' | 'name'>): string {
  return c.project && c.service ? `${c.project}/${c.service}` : c.name;
}

export const ContainerActionSchema = z.enum(['start', 'stop', 'restart']);
export type ContainerAction = z.infer<typeof ContainerActionSchema>;

/** Shown wherever the panel cannot reach Docker through the socket-proxy (REST 503, WS, UI). */
export const DOCKER_UNAVAILABLE_MESSAGE =
  "Немає зв'язку з Docker (socket-proxy). Перевір: docker compose -f deploy/compose.yml ps";
