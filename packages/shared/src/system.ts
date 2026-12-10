import { z } from 'zod';

/** Static host facts for the neofetch window. */
export const SystemInfoSchema = z.object({
  hostname: z.string(),
  user: z.literal('maksym'),
  kernel: z.string().nullable(),
  dockerVersion: z.string().nullable(),
  timezone: z.string(),
});
export type SystemInfo = z.infer<typeof SystemInfoSchema>;
