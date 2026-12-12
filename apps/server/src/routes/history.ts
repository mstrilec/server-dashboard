import {
  HistoryCursorSchema,
  HistoryEventKindSchema,
  HistoryRangeSchema,
  type ApiError,
} from '@sd/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { assertNick, InvalidInputError } from '../minecraft/commands.js';
import type { HistoryStore } from '../history/store.js';

const BAD_REQUEST: ApiError = { error: 'bad_request', message: 'Некоректний запит' };
const NOT_FOUND: ApiError = { error: 'not_found', message: 'Такого гравця в історії немає' };
const HOUR_MS = 3_600_000;

/** Empty query values (`?q=`) count as absent. */
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const int = (min: number, max?: number) => {
  const base = z.coerce.number().int().min(min);
  return max === undefined ? base : base.max(max);
};

function isRealDate(day: string): boolean {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const PlayersQuery = z.object({ range: HistoryRangeSchema.default('week') });
const TpsQuery = z.object({ hours: optional(int(1, 720)) });
/** Query strings are coerced here; the cursor's own rules come from the shared schema. */
const cursorOk = (q: { before?: number | undefined; beforeId?: number | undefined }): boolean =>
  HistoryCursorSchema.safeParse({ before: q.before, beforeId: q.beforeId }).success;

const EventsQuery = z
  .object({
    before: optional(int(0)),
    beforeId: optional(int(1)),
    limit: optional(int(1, 200)),
    kind: optional(HistoryEventKindSchema),
    since: optional(int(0)),
  })
  .refine(cursorOk);
const ChatQuery = z
  .object({
    q: optional(z.string().max(100)),
    player: optional(z.string()),
    day: optional(
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine(isRealDate),
    ),
    before: optional(int(0)),
    beforeId: optional(int(1)),
    limit: optional(int(1, 200)),
  })
  .refine(cursorOk);

export async function registerHistoryRoutes(
  app: FastifyInstance,
  store: HistoryStore,
  opts: { now?: () => number } = {},
): Promise<void> {
  const now = opts.now ?? Date.now;
  const bad = (reply: FastifyReply): FastifyReply => reply.code(400).send(BAD_REQUEST);
  const badNick = (reply: FastifyReply, err: InvalidInputError): FastifyReply =>
    reply.code(400).send({ error: 'invalid_input', message: err.message } satisfies ApiError);

  app.get('/api/history/players', async (request, reply) => {
    const q = PlayersQuery.safeParse(request.query);
    if (!q.success) return bad(reply);
    return store.playerTotals(q.data.range, now());
  });

  app.get('/api/history/activity', async () => store.activity(now()));

  app.get('/api/history/tps', async (request, reply) => {
    const q = TpsQuery.safeParse(request.query);
    if (!q.success) return bad(reply);
    return store.tps(now() - (q.data.hours ?? 24) * HOUR_MS);
  });

  app.get('/api/history/events', async (request, reply) => {
    const q = EventsQuery.safeParse(request.query);
    if (!q.success) return bad(reply);
    const { before, beforeId, limit, kind, since } = q.data;
    return store.events(before ?? null, limit ?? 50, {
      ...(beforeId !== undefined ? { beforeId } : {}),
      ...(kind !== undefined ? { kind } : {}),
      ...(since !== undefined ? { sinceMs: since } : {}),
    });
  });

  app.get('/api/history/chat', async (request, reply) => {
    const q = ChatQuery.safeParse(request.query);
    if (!q.success) return bad(reply);
    const { q: text, player, day, before, beforeId, limit } = q.data;
    if (player !== undefined) {
      try {
        assertNick(player);
      } catch (err) {
        if (err instanceof InvalidInputError) return badNick(reply, err);
        throw err;
      }
    }
    return store.chat({
      ...(text !== undefined ? { text } : {}),
      ...(player !== undefined ? { player } : {}),
      ...(day !== undefined ? { day } : {}),
      beforeMs: before ?? null,
      ...(beforeId !== undefined ? { beforeId } : {}),
      limit: limit ?? 50,
    });
  });

  app.get('/api/history/players/:nick', async (request, reply) => {
    const { nick } = request.params as { nick: string };
    try {
      assertNick(nick);
    } catch (err) {
      if (err instanceof InvalidInputError) return badNick(reply, err);
      throw err;
    }
    const detail = store.player(nick, now());
    return detail ?? reply.code(404).send(NOT_FOUND);
  });
}
