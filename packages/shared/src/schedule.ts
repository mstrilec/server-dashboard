import { z } from 'zod';

/** Нічний перезапуск Minecraft: увімкнено + час `HH:MM` за Києвом. */
export const ScheduleSettingsSchema = z.object({
  enabled: z.boolean(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
export type ScheduleSettings = z.infer<typeof ScheduleSettingsSchema>;
