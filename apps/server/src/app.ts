import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { originGuard } from './auth/origin.js';
import { classifyPath, registerSession } from './auth/session.js';
import type { Config } from './config.js';
import type { LogsDocker } from './docker/client.js';
import type { ContainerHistory } from './docker/container-history.js';
import type { ContainerService } from './docker/containers.js';
import { DockerUnavailableError } from './docker/errors.js';
import type { HistoryStore } from './history/store.js';
import type { SmartService } from './disk/smart.js';
import type { RestartScheduler } from './minecraft/schedule.js';
import type { McService } from './minecraft/service.js';
import type { WorldService } from './minecraft/world.js';
import type { MetricsHistory } from './metrics/history.js';
import type { MetricsSampler } from './metrics/sampler.js';
import type { PacksService } from './packs/service.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerContainerRoutes } from './routes/containers.js';
import { registerDiskRoutes } from './routes/disk.js';
import { registerHistoryRoutes } from './routes/history.js';
import { registerMinecraftRoutes } from './routes/minecraft.js';
import { registerMetricsRoutes } from './routes/metrics.js';
import { registerPacksRoutes } from './routes/packs.js';
import { registerScheduleRoutes } from './routes/schedule.js';
import { registerSystemRoutes } from './routes/system.js';
import type { SystemInfo } from '@sd/shared';
import { Hub } from './ws/hub.js';

/** Services from later tasks are added here as optional fields (fakes in tests). */
export interface AppDeps {
  config: Config;
  logger?: FastifyServerOptions['logger'];
  metrics?: { sampler: MetricsSampler; history: MetricsHistory };
  containers?: ContainerService;
  containerHistory?: ContainerHistory;
  minecraft?: McService;
  world?: WorldService;
  /** Needed (with metrics and containers) for the realtime hub. */
  docker?: LogsDocker;
  /** Host facts for neofetch (cached by the caller). */
  systemInfo?: () => Promise<SystemInfo>;
  smart?: SmartService;
  history?: HistoryStore;
  schedule?: RestartScheduler;
  packs?: PacksService;
}

async function registerWeb(app: FastifyInstance, webDist: string): Promise<void> {
  await app.register(fastifyStatic, { root: webDist });
  app.setNotFoundHandler(async (request, reply) => {
    const isPage = request.method === 'GET' && !classifyPath(request.url).isApi;
    if (isPage && (await stat(join(webDist, 'index.html')).catch(() => null))) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'not_found', message: 'Not found' });
  });
}

function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(
    (err: { statusCode?: number; error?: string; message: string }, request, reply) => {
      // Containers and Minecraft routes rethrow this; the message says what to check.
      if (err instanceof DockerUnavailableError) {
        request.log.warn({ err }, 'docker unavailable');
        return reply.code(503).send({ error: 'docker_unavailable', message: err.message });
      }
      // @fastify/rate-limit throws its errorResponseBuilder result; reply with the plain ApiError shape.
      if (err.statusCode === 429 && err.error === 'too_many') {
        return reply.code(429).send({ error: err.error, message: err.message });
      }
      if (err.statusCode && err.statusCode < 500) {
        return reply.code(err.statusCode).send({ error: 'bad_request', message: err.message });
      }
      request.log.error(err);
      return reply.code(500).send({ error: 'internal', message: 'Internal error' });
    },
  );
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const app = Fastify({ logger: deps.logger ?? true, trustProxy: '127.0.0.1' });

  registerErrorHandler(app);
  // The panel is never meant to be framed (clickjacking on the stop/restart buttons).
  app.addHook('onSend', async (_request, reply) => {
    reply.header('x-frame-options', 'DENY');
    reply.header('content-security-policy', "frame-ancestors 'none'");
  });
  app.addHook('onRequest', originGuard(config.origins));
  await registerSession(app, config);
  await registerAuthRoutes(app, config);
  if (deps.metrics) await registerMetricsRoutes(app, deps.metrics.history);
  if (deps.containers)
    await registerContainerRoutes(app, deps.containers, deps.minecraft, deps.containerHistory);
  if (deps.minecraft) await registerMinecraftRoutes(app, deps.minecraft);
  if (deps.systemInfo) await registerSystemRoutes(app, deps.systemInfo);
  if (deps.smart) await registerDiskRoutes(app, deps.smart);
  if (deps.history) await registerHistoryRoutes(app, deps.history);
  if (deps.schedule) await registerScheduleRoutes(app, deps.schedule);
  if (deps.packs) await registerPacksRoutes(app, deps.packs);
  if (deps.metrics && deps.containers && deps.docker) {
    await new Hub({
      containers: deps.containers,
      sampler: deps.metrics.sampler,
      docker: deps.docker,
      ...(deps.minecraft ? { minecraft: deps.minecraft } : {}),
      ...(deps.world ? { world: deps.world } : {}),
      origins: config.origins,
    }).register(app);
  }
  // Later tasks register their routes here when their service is present in deps.
  if (config.webDist) await registerWeb(app, config.webDist);

  return app;
}
