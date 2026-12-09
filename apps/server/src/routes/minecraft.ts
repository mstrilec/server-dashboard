import {
  CommandRequestSchema,
  KickRequestSchema,
  TeleportRequestSchema,
  type ApiError,
} from '@sd/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { InvalidInputError } from '../minecraft/commands.js';
import {
  McNotCreatedError,
  McNotReadyError,
  McPortBusyError,
  type McService,
} from '../minecraft/service.js';

const BAD_REQUEST: ApiError = { error: 'bad_request', message: 'Некоректний запит' };
class BadBody extends Error {}

const NickParamsSchema = z.object({ nick: z.string() });

/** Maps domain errors to API errors; anything else is a real 500. */
function mapError(err: unknown, reply: FastifyReply): FastifyReply {
  const send = (code: number, error: string): FastifyReply =>
    reply.code(code).send({ error, message: (err as Error).message } satisfies ApiError);
  if (err instanceof BadBody) return reply.code(400).send(BAD_REQUEST);
  if (err instanceof McNotCreatedError) return send(404, 'mc_not_created');
  if (err instanceof McPortBusyError) return send(409, 'mc_port_busy');
  if (err instanceof McNotReadyError) return send(409, 'mc_not_ready');
  if (err instanceof InvalidInputError) return send(400, 'invalid_input');
  throw err;
}

export async function registerMinecraftRoutes(app: FastifyInstance, mc: McService): Promise<void> {
  const guarded =
    (fn: (request: { body: unknown; params: unknown }) => Promise<unknown>, status = 200) =>
    async (request: { body: unknown; params: unknown }, reply: FastifyReply) => {
      try {
        const result = await fn(request);
        return status === 204 ? reply.code(204).send() : result;
      } catch (err) {
        return mapError(err, reply);
      }
    };

  app.get('/api/minecraft', async () => mc.refresh());

  for (const action of ['start', 'stop', 'restart'] as const) {
    app.post(
      `/api/minecraft/${action}`,
      guarded(() => mc[action](), 204),
    );
  }

  app.post(
    '/api/minecraft/command',
    guarded(async ({ body }) => {
      const parsed = CommandRequestSchema.safeParse(body);
      if (!parsed.success) throw new BadBody();
      return { output: await mc.command(parsed.data.command) };
    }),
  );

  app.post(
    '/api/minecraft/teleport',
    guarded(async ({ body }) => {
      const parsed = TeleportRequestSchema.safeParse(body);
      if (!parsed.success) throw new BadBody();
      return { output: await mc.teleport(parsed.data) };
    }),
  );

  for (const action of ['op', 'deop'] as const) {
    app.post(
      `/api/minecraft/players/:nick/${action}`,
      guarded(async ({ params }) => {
        const p = NickParamsSchema.safeParse(params);
        if (!p.success) throw new BadBody();
        return { output: await mc[action](p.data.nick) };
      }),
    );
  }

  app.post(
    '/api/minecraft/players/:nick/kick',
    guarded(async ({ body, params }) => {
      const p = NickParamsSchema.safeParse(params);
      const b = KickRequestSchema.safeParse(body ?? {});
      if (!p.success || !b.success) throw new BadBody();
      return { output: await mc.kick(p.data.nick, b.data.reason) };
    }),
  );
}
