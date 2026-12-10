import type { FastifyInstance } from 'fastify';
import { hashPassword } from '../src/auth/password.js';
import { buildApp, type AppDeps } from '../src/app.js';
import type { Config } from '../src/config.js';

export const TEST_PASSWORD = 'correct horse battery staple';
export const TEST_ORIGIN = 'http://dash.test';
export const TEST_SECRET_HEX = 'ab'.repeat(32);

let cachedHash: Promise<string> | undefined;
/** argon2 is deliberately slow, so hash the test password once per test file. */
export function testPasswordHash(): Promise<string> {
  cachedHash ??= hashPassword(TEST_PASSWORD);
  return cachedHash;
}

export async function makeTestConfig(overrides: Partial<Config> = {}): Promise<Config> {
  return {
    port: 0,
    host: '127.0.0.1',
    passwordHash: await testPasswordHash(),
    sessionSecretHex: TEST_SECRET_HEX,
    origins: [TEST_ORIGIN],
    dockerUrl: 'http://127.0.0.1:2375',
    rcon: { host: '127.0.0.1', port: 25575, password: 'rcon-test' },
    mcPort: 25588,
    mcDataDir: '/mc',
    hostRoot: '/host',
    dataDir: '/data',
    topologyConfigPath: '/config/dashboard.config.json',
    webDist: null,
    timezone: 'Europe/Kyiv',
    mcLogTz: 'UTC',
    smartPath: '/smart/nvme0.json',
    ...overrides,
  };
}

/** Fresh app per call, so rate limits never leak between tests. */
export async function buildTestApp(
  deps: Partial<Omit<AppDeps, 'config'>> & { config?: Partial<Config> } = {},
): Promise<FastifyInstance> {
  const { config, ...rest } = deps;
  const app = await buildApp({ logger: false, ...rest, config: await makeTestConfig(config) });
  await app.ready();
  return app;
}

export function extractSessionCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const line = raw.find((c) => c.startsWith('sd_session='));
  if (!line) throw new Error('no sd_session cookie in response');
  return line.split(';')[0]!;
}

/** Logs in and returns a `Cookie` header value for authenticated requests. */
export async function loginCookie(app: FastifyInstance): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { origin: TEST_ORIGIN },
    payload: { password: TEST_PASSWORD },
  });
  if (res.statusCode !== 204) throw new Error(`login failed in test helper: ${res.statusCode}`);
  return extractSessionCookie(res.headers['set-cookie']);
}

/** App plus a ready-to-use logged-in cookie and the headers a POST needs. */
export async function buildLoggedInApp(deps: Parameters<typeof buildTestApp>[0] = {}) {
  const app = await buildTestApp(deps);
  const cookie = await loginCookie(app);
  return { app, cookie, headers: { cookie, origin: TEST_ORIGIN } };
}
