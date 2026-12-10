import type { FastifyInstance } from 'fastify';
import type { SmartReport } from '@sd/shared';

export async function registerDiskRoutes(
  app: FastifyInstance,
  smart: { report(): SmartReport },
): Promise<void> {
  app.get('/api/disk/smart', async () => smart.report());
}
