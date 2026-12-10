import { z } from 'zod';

/** `unknown`: Docker (socket-proxy) has not answered, so whether the container exists is unknown. */
export const McStatusSchema = z.enum([
  'unknown',
  'missing',
  'stopped',
  'crashed',
  'starting',
  'running',
]);
export type McStatus = z.infer<typeof McStatusSchema>;

export const PlayerSchema = z.object({
  name: z.string(),
  op: z.boolean(),
  dimension: z.string().nullable(),
  pos: z.object({ x: z.number(), y: z.number(), z: z.number() }).nullable(),
});
export type Player = z.infer<typeof PlayerSchema>;

export const McStateSchema = z.object({
  status: McStatusSchema,
  containerId: z.string().nullable(),
  startedAt: z.string().nullable(),
  players: z.array(PlayerSchema),
  online: z.number(),
  max: z.number().nullable(),
  tps: z.number().nullable(),
  memoryBytes: z.number().nullable(),
  memoryLimitBytes: z.number().nullable(),
  /**
   * Why `starting` may never end: RCON rejected the password (`auth`), or the server has
   * been starting for over 5 minutes without RCON answering (`slow`). Null otherwise.
   */
  rconProblem: z.enum(['auth', 'slow']).nullable(),
});
export type McState = z.infer<typeof McStateSchema>;

export const TeleportRequestSchema = z.object({
  who: z.string(),
  to: z.union([
    z.object({ player: z.string() }),
    z.object({ x: z.number(), y: z.number(), z: z.number() }),
  ]),
});
export type TeleportRequest = z.infer<typeof TeleportRequestSchema>;

export const KickRequestSchema = z.object({ reason: z.string().optional() });
export type KickRequest = z.infer<typeof KickRequestSchema>;

export const CommandRequestSchema = z.object({ command: z.string() });
export type CommandRequest = z.infer<typeof CommandRequestSchema>;

export const CommandResultSchema = z.object({ output: z.string() });
export type CommandResult = z.infer<typeof CommandResultSchema>;
