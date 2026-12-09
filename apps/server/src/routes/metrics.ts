import type { FastifyInstance } from 'fastify';
import type { MetricsHistory } from '../metrics/history.js';

const DAY_MS = 86_400_000;

export async function registerMetricsRoutes(
  app: FastifyInstance,
  history: MetricsHistory,
): Promise<void> {
  app.get('/api/metrics/history', async () => history.since(Date.now() - DAY_MS));
}
