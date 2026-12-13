import { ScheduleSettingsSchema, type ApiError } from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import type { RestartScheduler } from '../minecraft/schedule.js';

const BAD_TIME: ApiError = { error: 'bad_request', message: 'Time must be in HH:MM format' };

export async function registerScheduleRoutes(
  app: FastifyInstance,
  scheduler: RestartScheduler,
): Promise<void> {
  app.get('/api/minecraft/schedule', async () => scheduler.state());

  app.put('/api/minecraft/schedule', async (request, reply) => {
    const parsed = ScheduleSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(BAD_TIME);
    return scheduler.update(parsed.data);
  });
}
