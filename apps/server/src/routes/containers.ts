import { ContainerActionSchema } from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import {
  ContainerNotFoundError,
  ProtectedContainerError,
  type ContainerService,
} from '../docker/containers.js';
import type { ContainerHistory } from '../docker/container-history.js';
import { McNotCreatedError, McPortBusyError, type McService } from '../minecraft/service.js';

const DAY_MS = 86_400_000;

export async function registerContainerRoutes(
  app: FastifyInstance,
  containers: ContainerService,
  minecraft?: McService,
  history?: ContainerHistory,
): Promise<void> {
  /** Starting Minecraft from here gets the same port check as the Minecraft tab. */
  const start = async (id: string): Promise<void> => {
    if (minecraft && (await containers.get(id))?.kind === 'minecraft') await minecraft.start();
    else await containers.act(id, 'start');
  };

  app.get('/api/containers', async () => containers.list());
  if (history) app.get('/api/containers/history', async () => history.since(Date.now() - DAY_MS));

  app.post<{ Params: { id: string; action: string } }>(
    '/api/containers/:id/:action',
    async (request, reply) => {
      const action = ContainerActionSchema.safeParse(request.params.action);
      if (!action.success) {
        return reply.code(400).send({ error: 'bad_action', message: 'Unknown action' });
      }
      try {
        if (action.data === 'start') await start(request.params.id);
        else await containers.act(request.params.id, action.data);
        return reply.code(204).send();
      } catch (err) {
        if (err instanceof ProtectedContainerError) {
          return reply.code(403).send({ error: 'protected', message: err.message });
        }
        if (err instanceof McPortBusyError) {
          return reply.code(409).send({ error: 'mc_port_busy', message: err.message });
        }
        if (err instanceof McNotCreatedError) {
          return reply.code(404).send({ error: 'mc_not_created', message: err.message });
        }
        if (err instanceof ContainerNotFoundError) {
          return reply.code(404).send({ error: 'not_found', message: err.message });
        }
        throw err;
      }
    },
  );
}
