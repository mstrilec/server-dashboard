import { z } from 'zod';

/** Rolling 7 / 30 days up to now, or all time. */
export const HistoryRangeSchema = z.enum(['week', 'month', 'all']);
export type HistoryRange = z.infer<typeof HistoryRangeSchema>;

export const PlayerTotalSchema = z.object({
  player: z.string(),
  seconds: z.number(),
  sessions: z.number(),
  lastSeen: z.number(),
});
export type PlayerTotal = z.infer<typeof PlayerTotalSchema>;

/** `day` — YYYY-MM-DD in Kyiv time. */
export const ActivityDaySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  seconds: z.number(),
});
export type ActivityDay = z.infer<typeof ActivityDaySchema>;

export const TpsPointSchema = z.object({
  at: z.number(),
  tps: z.number(),
  mspt: z.number(),
  worstDim: z.string(),
  worstTps: z.number(),
});
export type TpsPoint = z.infer<typeof TpsPointSchema>;

export const HistoryEventKindSchema = z.enum([
  'join',
  'leave',
  'advancement',
  'lag',
  'server_start',
  'server_stop',
  'restart',
]);
export type HistoryEventKind = z.infer<typeof HistoryEventKindSchema>;

export const HistoryEventSchema = z.object({
  id: z.number(),
  at: z.number(),
  kind: HistoryEventKindSchema,
  player: z.string().nullable(),
  text: z.string().nullable(),
});
export type HistoryEvent = z.infer<typeof HistoryEventSchema>;

/**
 * Page cursor of the event and chat feeds (`?before=&beforeId=`): rows strictly older than the
 * last one shown, in the feeds' `(at, id)` order, so rows sharing its millisecond are not
 * skipped. `beforeId` is optional for older clients (`before` alone means `at < before`) but
 * is only valid together with `before`.
 */
export const HistoryCursorSchema = z
  .object({
    before: z.number().int().min(0).optional(),
    beforeId: z.number().int().min(1).optional(),
  })
  .refine((c) => c.beforeId === undefined || c.before !== undefined, {
    message: 'beforeId needs before',
    path: ['beforeId'],
  });
export type HistoryCursor = z.infer<typeof HistoryCursorSchema>;

export const ChatMessageSchema = z.object({
  id: z.number(),
  at: z.number(),
  player: z.string(),
  text: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const PlayerDetailSchema = z.object({
  player: z.string(),
  firstSeen: z.number(),
  lastSeen: z.number(),
  totalSeconds: z.number(),
  sessions: z.array(z.object({ start: z.number(), end: z.number().nullable() })),
  advancements: z.array(
    z.object({
      at: z.number(),
      title: z.string(),
      type: z.enum(['advancement', 'goal', 'challenge']),
    }),
  ),
});
export type PlayerDetail = z.infer<typeof PlayerDetailSchema>;

export const RestartOutcomeSchema = z.enum([
  'ok',
  'skipped_stopped',
  'cancelled_save',
  'cancelled_manual',
  'failed_timeout',
]);
export type RestartOutcome = z.infer<typeof RestartOutcomeSchema>;

export const RestartResultSchema = z.object({
  at: z.number(),
  outcome: RestartOutcomeSchema,
  durationSec: z.number().nullable(),
});
export type RestartResult = z.infer<typeof RestartResultSchema>;
