import { z } from 'zod';
import { RestartResultSchema } from './history.js';

/** Nightly Minecraft restart: enabled + the `HH:MM` time in Kyiv time. */
export const ScheduleSettingsSchema = z.object({
  enabled: z.boolean(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
export type ScheduleSettings = z.infer<typeof ScheduleSettingsSchema>;

export const SchedulePhaseSchema = z.enum(['idle', 'countdown', 'saving', 'restarting', 'waiting']);
export type SchedulePhase = z.infer<typeof SchedulePhaseSchema>;

export const ScheduleStateSchema = z.object({
  settings: ScheduleSettingsSchema,
  /** Epoch ms of the next (or running) restart; `null` when disabled. */
  nextRunAt: z.number().nullable(),
  phase: SchedulePhaseSchema,
  lastResult: RestartResultSchema.nullable(),
});
export type ScheduleState = z.infer<typeof ScheduleStateSchema>;
