import { z } from 'zod';
import { ContainerSummarySchema } from './containers.js';
import { McStateSchema } from './minecraft.js';
import { MetricsSnapshotSchema } from './metrics.js';
import { WorldStateSchema } from './world.js';

export const ChannelSchema = z.union([
  z.literal('metrics'),
  z.literal('containers'),
  z.literal('minecraft'),
  z.literal('world'),
  z.string().regex(/^logs:[A-Za-z0-9_.-]+$/) as z.ZodType<`logs:${string}`>,
]);
export type Channel = z.infer<typeof ChannelSchema>;

export const ClientMessageSchema = z.object({
  type: z.enum(['subscribe', 'unsubscribe']),
  channel: ChannelSchema,
});
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('metrics'), data: MetricsSnapshotSchema }),
  z.object({ type: z.literal('containers'), data: z.array(ContainerSummarySchema) }),
  z.object({ type: z.literal('minecraft'), data: McStateSchema }),
  z.object({ type: z.literal('world'), data: WorldStateSchema }),
  z.object({ type: z.literal('log'), containerId: z.string(), lines: z.array(z.string()) }),
  // `channel` is set when the error concerns one subscription (unknown container, log stream failed).
  z.object({ type: z.literal('error'), message: z.string(), channel: ChannelSchema.optional() }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export const ApiErrorSchema = z.object({ error: z.string(), message: z.string() });
export type ApiError = z.infer<typeof ApiErrorSchema>;
