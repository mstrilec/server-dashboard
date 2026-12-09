import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createMetricsSource } from './metrics/collector.js';
import { MetricsHistory } from './metrics/history.js';
import { MetricsSampler } from './metrics/sampler.js';

const config = loadConfig(process.env);

mkdirSync(config.dataDir, { recursive: true });
const history = new MetricsHistory(join(config.dataDir, 'metrics.db'));
// `app` is created below; the sampler only logs after start(), by which time it exists.
const sampler = new MetricsSampler(createMetricsSource(config.hostRoot), history, {
  logger: { warn: (obj, msg) => app.log.warn(obj, msg) },
});

const app = await buildApp({ config, metrics: { sampler, history } });
app.addHook('onClose', async () => {
  sampler.stop();
  history.close();
});
sampler.start();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().finally(() => process.exit(0));
  });
}

await app.listen({ port: config.port, host: config.host });
