import { z } from 'zod';

export const SmartHealthSchema = z.enum(['good', 'warn', 'bad']);
export type SmartHealth = z.infer<typeof SmartHealthSchema>;

const SmartReadableSchema = z.object({
  configured: z.literal(true),
  readable: z.literal(true),
  stale: z.boolean(),
  checkedAt: z.number(),
  model: z.string(),
  firmware: z.string(),
  wearPercent: z.number(),
  powerOnHours: z.number(),
  temperatureC: z.number().nullable(),
  availableSpare: z.number(),
  spareThreshold: z.number(),
  mediaErrors: z.number(),
  criticalWarning: z.number(),
  unsafeShutdowns: z.number(),
  writtenBytes: z.number(),
  health: SmartHealthSchema,
});

/** NVMe health written by the host's strlts-smart timer (smartctl JSON, parsed). */
export const SmartReportSchema = z.discriminatedUnion('configured', [
  z.object({ configured: z.literal(false) }),
  z.discriminatedUnion('readable', [
    z.object({ configured: z.literal(true), readable: z.literal(false), error: z.string() }),
    SmartReadableSchema,
  ]),
]);
export type SmartReport = z.infer<typeof SmartReportSchema>;
