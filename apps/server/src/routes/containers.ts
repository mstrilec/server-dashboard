import { ContainerActionSchema } from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import {
  ContainerNotFoundError,
  ProtectedContainerError,
  type ContainerService,
} from '../docker/containers.js';

export async function registerContainerRoutes(
  app: FastifyInstance,
  containers: ContainerService,
): Promise<void> {
  app.get('/api/containers', async () => containers.list());

  app.post<{ Params: { id: string; action: string } }>(
    '/api/containers/:id/:action',
    async (request, reply) => {
      const action = ContainerActionSchema.safeParse(request.params.action);
      if (!action.success) {
        return reply.code(400).send({ error: 'bad_action', message: 'Невідома дія' });
      }
      try {
        await containers.act(request.params.id, action.data);
        return reply.code(204).send();
      } catch (err) {
        if (err instanceof ProtectedContainerError) {
          return reply.code(403).send({ error: 'protected', message: err.message });
        }
        if (err instanceof ContainerNotFoundError) {
          return reply.code(404).send({ error: 'not_found', message: err.message });
        }
        throw err;
      }
    },
  );
}
