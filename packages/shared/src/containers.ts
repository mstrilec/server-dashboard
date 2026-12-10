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
  protected: z.boolean(),
  kind: z.literal('minecraft').nullable(),
});
export type ContainerSummary = z.infer<typeof ContainerSummarySchema>;

export const ContainerActionSchema = z.enum(['start', 'stop', 'restart']);
export type ContainerAction = z.infer<typeof ContainerActionSchema>;

/** Shown wherever the panel cannot reach Docker through the socket-proxy (REST 503, WS, UI). */
export const DOCKER_UNAVAILABLE_MESSAGE =
  "Немає зв'язку з Docker (socket-proxy). Перевір: docker compose -f deploy/compose.yml ps";
