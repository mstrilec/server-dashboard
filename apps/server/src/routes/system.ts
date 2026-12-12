import type { FastifyInstance } from 'fastify';
import type { SystemInfo } from '@sd/shared';

export async function registerSystemRoutes(
  app: FastifyInstance,
  getInfo: () => Promise<SystemInfo>,
): Promise<void> {
  app.get('/api/system', async () => getInfo());
}
