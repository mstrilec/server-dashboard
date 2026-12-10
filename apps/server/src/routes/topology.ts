import type { FastifyInstance } from 'fastify';
import type { Topology } from '@sd/shared';
import type { ContainerService } from '../docker/containers.js';
import type { MetricsSampler } from '../metrics/sampler.js';
import { buildTopology, type TopologyConfig } from '../topology/topology.js';

export async function registerTopologyRoutes(
  app: FastifyInstance,
  deps: { containers: ContainerService; sampler: MetricsSampler; config: TopologyConfig },
): Promise<void> {
  app.get('/api/topology', async (): Promise<Topology> => {
    const snap = deps.sampler.latest();
    return buildTopology(deps.config, await deps.containers.list(), {
      os: snap?.os ?? 'unknown',
      uptimeSec: snap?.uptimeSec ?? 0,
    });
  });
}
