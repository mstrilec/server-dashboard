import type { ApiError } from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import type { PacksService } from '../packs/service.js';

const NOT_FOUND: ApiError = { error: 'not_found', message: 'Not found' };
const SCANNING: ApiError = { error: 'scanning', message: 'Packs are still being scanned' };

export async function registerPacksRoutes(
  app: FastifyInstance,
  packs: Pick<PacksService, 'list' | 'all' | 'detail'>,
): Promise<void> {
  app.get('/api/packs', async () => packs.list());

  // A static route, so it wins over `:id`; a pack folder named `all` is ignored by the scan.
  app.get('/api/packs/all', async () => packs.all());

  app.get('/api/packs/:id', async (request, reply) => {
    if (packs.list().status === 'scanning') return reply.code(503).send(SCANNING);
    // Looked up among the ids of the last scan only; the id never becomes part of a path.
    const { id } = request.params as { id: string };
    return packs.detail(id) ?? reply.code(404).send(NOT_FOUND);
  });
}
