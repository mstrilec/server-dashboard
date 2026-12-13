import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDocker } from './docker/client.js';
import { ContainerHistory } from './docker/container-history.js';
import { ContainerService } from './docker/containers.js';
import { SmartService } from './disk/smart.js';
import { LogIngestor } from './history/ingest.js';
import { HistoryStore } from './history/store.js';
import { createMetricsSource } from './metrics/collector.js';
import { RestartScheduler } from './minecraft/schedule.js';
import { McService } from './minecraft/service.js';
import { isPortInUse } from './minecraft/port-check.js';
import { TpsSampler } from './minecraft/tps.js';
import { WorldService } from './minecraft/world.js';
import { createRcon } from './minecraft/rcon.js';
import { MetricsHistory } from './metrics/history.js';
import { MetricsSampler } from './metrics/sampler.js';
import { PacksService } from './packs/service.js';
import { cachedSystemInfo } from './system/info.js';

const config = loadConfig(process.env);

mkdirSync(config.dataDir, { recursive: true });
const history = new MetricsHistory(join(config.dataDir, 'metrics.db'));
// `app` is created below; the sampler only logs after start(), by which time it exists.
const sampler = new MetricsSampler(createMetricsSource(config.hostRoot), history, {
  logger: { warn: (obj, msg) => app.log.warn(obj, msg) },
});

const docker = createDocker(config.dockerUrl);
const containerHistory = new ContainerHistory(join(config.dataDir, 'metrics.db'));
const containers = new ContainerService(docker, {
  history: containerHistory,
  logger: { warn: (obj, msg) => app.log.warn(obj, msg) },
});

const rcon = createRcon(config.rcon);
/** ops.json is written by the game; a missing or unreadable file just means "nobody is op". */
async function readOps(): Promise<string[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(config.mcDataDir, 'ops.json'), 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((e: unknown) => {
      const name = (e as { name?: unknown } | null)?.name;
      return typeof name === 'string' ? [name] : [];
    });
  } catch {
    return [];
  }
}
const minecraft = new McService({
  containers,
  rcon,
  portInUse: (p) => isPortInUse(p),
  readOps,
  mcPort: config.mcPort,
  logger: {
    debug: (obj, msg) => app.log.debug(obj, msg),
    warn: (obj, msg) => app.log.warn(obj as object, msg),
  },
});
const world = new WorldService({
  rcon,
  mcStatus: () => minecraft.state().status,
  logger: { warn: (obj, msg) => app.log.warn(obj as object, msg) },
});

const systemInfo = cachedSystemInfo({
  readFile: (p) => readFile(p, 'utf8'),
  dockerVersion: async () => (await docker.version()).Version ?? null,
  hostname,
  timezone: config.timezone,
});

const smart = new SmartService(config.smartPath);

// Log file names are dated in the Minecraft server's zone, like the timestamps inside.
const packs = new PacksService({
  dir: config.packsDir,
  current: config.mcPack,
  tz: config.mcLogTz,
  logger: { warn: (obj, msg) => app.log.warn(obj, msg) },
});

const historyStore = new HistoryStore(
  join(config.dataDir, 'mc-history.db'),
  config.timezone,
  () => minecraft.state().status === 'running',
);
const ingestor = new LogIngestor({
  dir: join(config.mcDataDir, 'logs'),
  store: historyStore,
  tz: config.mcLogTz,
  logger: {
    debug: (obj, msg) => app.log.debug(obj, msg),
    info: (obj, msg) => app.log.info(obj, msg),
    warn: (obj, msg) => app.log.warn(obj, msg),
  },
});

const tpsSampler = new TpsSampler({
  rcon,
  mcStatus: () => minecraft.state().status,
  store: historyStore,
  logger: {
    debug: (obj, msg) => app.log.debug(obj, msg),
    warn: (obj, msg) => app.log.warn(obj as object, msg),
  },
});

const schedule = new RestartScheduler({
  store: historyStore,
  mc: minecraft,
  rcon,
  tz: config.timezone,
  logger: {
    debug: (obj, msg) => app.log.debug(obj, msg),
    info: (obj, msg) => app.log.info(obj, msg),
    warn: (obj, msg) => app.log.warn(obj, msg),
  },
});

const app = await buildApp({
  config,
  metrics: { sampler, history },
  containers,
  containerHistory,
  docker,
  minecraft,
  world,
  systemInfo,
  smart,
  history: historyStore,
  schedule,
  packs,
});
app.addHook('onClose', async () => {
  schedule.stop(); // first: no restart step may run against closing services
  clearInterval(mcRefresh);
  sampler.stop();
  smart.stop();
  packs.stop();
  minecraft.stopPolling();
  world.stopPolling();
  await rcon.close();
  containers.unwatch();
  ingestor.stop();
  tpsSampler.stop();
  historyStore.close();
  history.close();
  containerHistory.close();
});
sampler.start();
smart.start();
containers.watch();
// McService polls every 5 s only while a dashboard watches; keep its state fresh otherwise
// (TPS sampler, history's "server running", overview, scheduled restart). The first refresh runs
// right away so the state is not `unknown` for the first minute.
const refreshMinecraft = (): void => {
  minecraft.refresh().catch((err) => app.log.warn({ err }, 'minecraft state refresh failed'));
};
const mcRefresh = setInterval(refreshMinecraft, 60_000);
mcRefresh.unref();
refreshMinecraft();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().finally(() => process.exit(0));
  });
}

await app.listen({ port: config.port, host: config.host });
tpsSampler.start();
schedule.start();
packs.start();
void ingestor.start().catch((err) => app.log.error({ err }, 'minecraft log ingestion failed'));
