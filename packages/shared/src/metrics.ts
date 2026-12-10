import { z } from 'zod';

export const MetricsSnapshotSchema = z.object({
  at: z.number(),
  cpu: z.object({ percent: z.number(), model: z.string(), cores: z.number() }),
  memory: z.object({ usedBytes: z.number(), totalBytes: z.number() }),
  // df-style: used excludes the root reserve; the share shown is used / (used + avail).
  disk: z
    .object({ usedBytes: z.number(), totalBytes: z.number(), availBytes: z.number() })
    .nullable(),
  temperatureC: z.number().nullable(),
  network: z.object({ rxBytesPerSec: z.number(), txBytesPerSec: z.number() }),
  uptimeSec: z.number(),
  os: z.string(),
});
export type MetricsSnapshot = z.infer<typeof MetricsSnapshotSchema>;

export const MetricsPointSchema = z.object({
  at: z.number(),
  cpu: z.number(),
  memUsedBytes: z.number(),
  tempC: z.number().nullable(),
  rxBps: z.number(),
  txBps: z.number(),
});
export type MetricsPoint = z.infer<typeof MetricsPointSchema>;
