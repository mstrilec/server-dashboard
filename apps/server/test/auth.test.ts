import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ApiErrorSchema } from '@sd/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { isAllowedOrigin } from '../src/auth/origin.js';
import {
  TEST_ORIGIN,
  TEST_PASSWORD,
  TEST_SECRET_HEX,
  buildLoggedInApp,
  buildTestApp,
  extractSessionCookie,
  makeTestConfig,
} from './helpers.js';

const apps: FastifyInstance[] = [];
async function app(...args: Parameters<typeof buildTestApp>) {
  const a = await buildTestApp(...args);
  apps.push(a);
  return a;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

function login(a: FastifyInstance, password: string, headers: Record<string, string> = {}) {
  return a.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { origin: TEST_ORIGIN, ...headers },
    payload: { password },
  });
}

describe('loadConfig', () => {
  const valid = {
    DASHBOARD_PASSWORD_HASH: '$argon2id$x',
    SESSION_SECRET: TEST_SECRET_HEX,
    DASHBOARD_ORIGINS: 'http://a.test, http://b.test',
    RCON_PASSWORD: 'secret',
  };

  it('names the missing variables', () => {
    expect(() => loadConfig({})).toThrow(/DASHBOARD_PASSWORD_HASH/);
    expect(() => loadConfig({})).toThrow(/SESSION_SECRET/);
  });

  it('rejects a session secret that is not 64 hex chars', () => {
    expect(() => loadConfig({ ...valid, SESSION_SECRET: 'abc' })).toThrow(/SESSION_SECRET/);
  });

  it('applies defaults and parses lists and numbers', () => {
    const c = loadConfig({ ...valid, PORT: '9000' });
    expect(c).toMatchObject({
      port: 9000,
      host: '0.0.0.0',
      origins: ['http://a.test', 'http://b.test'],
      dockerUrl: 'http://127.0.0.1:2375',
      rcon: { host: '127.0.0.1', port: 25575, password: 'secret' },
      mcPort: 25588,
      mcDataDir: '/mc',
      hostRoot: '/host',
      dataDir: '/data',
      topologyConfigPath: '/config/dashboard.config.json',
      webDist: null,
    });
    expect(loadConfig(valid).port).toBe(8090);
  });

  it('rejects a hash that is not argon2 (e.g. $ mangled by env_file)', () => {
    expect(() => loadConfig({ ...valid, DASHBOARD_PASSWORD_HASH: 'argon2idv=19m=65536' })).toThrow(
      /DASHBOARD_PASSWORD_HASH/,
    );
    expect(() => loadConfig({ ...valid, DASHBOARD_PASSWORD_HASH: 'plaintext' })).toThrow(
      /DASHBOARD_PASSWORD_HASH/,
    );
  });

  it('rejects a non-numeric port', () => {
    expect(() => loadConfig({ ...valid, PORT: 'abc' })).toThrow(/PORT/);
  });
});

describe('password hashing', () => {
  it('verifies argon2id hashes and rejects wrong or malformed input', async () => {
    const hash = await hashPassword('hunter2');
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(hash, 'hunter2')).toBe(true);
    expect(await verifyPassword(hash, 'hunter3')).toBe(false);
    await expect(verifyPassword('not-a-hash', 'hunter2')).rejects.toThrow();
  });
});

describe('isAllowedOrigin', () => {
  const allowed = ['http://a.test', 'https://b.test:8443/'];
  it('matches exactly, ignoring a trailing slash in config', () => {
    expect(isAllowedOrigin('http://a.test', allowed)).toBe(true);
    expect(isAllowedOrigin('https://b.test:8443', allowed)).toBe(true);
  });
  it('rejects missing, null, different scheme/port/host and prefix tricks', () => {
    expect(isAllowedOrigin(undefined, allowed)).toBe(false);
    expect(isAllowedOrigin('null', allowed)).toBe(false);
    expect(isAllowedOrigin('https://a.test', allowed)).toBe(false);
    expect(isAllowedOrigin('http://a.test:81', allowed)).toBe(false);
    expect(isAllowedOrigin('http://a.test.evil.test', allowed)).toBe(false);
  });
});

describe('login', () => {
  it('correct password -> 204 and a hardened session cookie', async () => {
    const a = await app();
    const res = await login(a, TEST_PASSWORD);
    expect(res.statusCode).toBe(204);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain('sd_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=2592000');
    expect(cookie).not.toContain('Secure');
  });

  it('sets Secure when the proxy at 127.0.0.1 says https, not otherwise', async () => {
    const a = await app();
    const https = await login(a, TEST_PASSWORD, { 'x-forwarded-proto': 'https' });
    expect(String(https.headers['set-cookie'])).toContain('Secure');
    const plain = await login(a, TEST_PASSWORD);
    expect(String(plain.headers['set-cookie'])).not.toContain('Secure');
  });

  it('ignores x-forwarded-proto from an untrusted peer', async () => {
    const a = await app();
    const res = await a.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '203.0.113.9',
      headers: { origin: TEST_ORIGIN, 'x-forwarded-proto': 'https' },
      payload: { password: TEST_PASSWORD },
    });
    expect(res.statusCode).toBe(204);
    expect(String(res.headers['set-cookie'])).not.toContain('Secure');
  });

  it('wrong password -> 401 with Ukrainian message and no cookie', async () => {
    const a = await app();
    const res = await login(a, 'nope');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'bad_password', message: 'Неправильний пароль' });
    expect(ApiErrorSchema.safeParse(res.json()).success).toBe(true);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('malformed body -> 400, never a session', async () => {
    const a = await app();
    for (const payload of [
      {},
      { password: 123 },
      { password: '' },
      { password: 'x'.repeat(2000) },
    ]) {
      const res = await a.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { origin: TEST_ORIGIN },
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('bad_request');
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('6th attempt within a minute -> 429', async () => {
    const a = await app();
    for (let i = 0; i < 5; i++) expect((await login(a, 'nope')).statusCode).toBe(401);
    const res = await login(a, TEST_PASSWORD);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({
      error: 'too_many',
      message: 'Забагато спроб. Спробуй за хвилину',
    });
  });

  it('rate limit is per IP', async () => {
    const a = await app();
    for (let i = 0; i < 5; i++) await login(a, 'nope');
    const other = await a.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '10.1.2.3',
      headers: { origin: TEST_ORIGIN },
      payload: { password: TEST_PASSWORD },
    });
    expect(other.statusCode).toBe(204);
  });

  it('a fresh app starts with a clean limit', async () => {
    const a = await app();
    expect((await login(a, TEST_PASSWORD)).statusCode).toBe(204);
  });

  it('logs failed attempts at warn with the client IP', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const a = await app({ logger: { level: 'warn', stream } });
    await login(a, 'nope');
    const entry = lines
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => l.level === 40);
    expect(entry).toBeDefined();
    expect(JSON.stringify(entry)).toContain('127.0.0.1');
    expect(lines.join('')).not.toContain('nope');
  });
});

describe('session', () => {
  it('/api/auth/me: 401 without cookie, 204 with', async () => {
    const a = await app();
    const anon = await a.inject({ method: 'GET', url: '/api/auth/me' });
    expect(anon.statusCode).toBe(401);
    expect(anon.json()).toEqual({ error: 'unauthorized', message: 'Потрібно увійти' });

    const cookie = extractSessionCookie((await login(a, TEST_PASSWORD)).headers['set-cookie']);
    const me = await a.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(204);
  });

  it('a garbage or tampered cookie is not a session', async () => {
    const a = await app();
    const cookie = extractSessionCookie((await login(a, TEST_PASSWORD)).headers['set-cookie']);
    const tampered = cookie.slice(0, -4) + (cookie.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    for (const c of ['sd_session=garbage', tampered]) {
      const res = await a.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: c } });
      expect(res.statusCode).toBe(401);
    }
  });

  it('a cookie signed with another secret is rejected', async () => {
    const a = await app();
    const b = await app({ config: { sessionSecretHex: 'cd'.repeat(32) } });
    const cookie = extractSessionCookie((await login(a, TEST_PASSWORD)).headers['set-cookie']);
    const res = await b.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(res.statusCode).toBe(401);
  });

  it('logout -> 204 and clears the cookie', async () => {
    const { app: a, headers } = await buildLoggedInApp();
    apps.push(a);
    const res = await a.inject({ method: 'POST', url: '/api/auth/logout', headers });
    expect(res.statusCode).toBe(204);
    const cleared = String(res.headers['set-cookie']);
    expect(cleared).toContain('sd_session=;');
    expect(cleared).toContain('Max-Age=0');
  });

  it('requireSession guards arbitrary routes', async () => {
    const a = await buildApp({ logger: false, config: await makeTestConfig() });
    apps.push(a);
    a.get('/api/secret', { preHandler: a.requireSession }, async () => ({ ok: true }));
    await a.ready();
    expect((await a.inject({ method: 'GET', url: '/api/secret' })).statusCode).toBe(401);
    const cookie = extractSessionCookie((await login(a, TEST_PASSWORD)).headers['set-cookie']);
    const res = await a.inject({ method: 'GET', url: '/api/secret', headers: { cookie } });
    expect(res.json()).toEqual({ ok: true });
  });

  it('default-deny: unknown /api paths and logout need a session', async () => {
    const a = await app();
    const unknown = await a.inject({ method: 'GET', url: '/api/whatever' });
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json()).toEqual({ error: 'unauthorized', message: 'Потрібно увійти' });
    const logout = await a.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: TEST_ORIGIN },
    });
    expect(logout.statusCode).toBe(401);
    const cookie = extractSessionCookie((await login(a, TEST_PASSWORD)).headers['set-cookie']);
    const authed = await a.inject({ method: 'GET', url: '/api/whatever', headers: { cookie } });
    expect(authed.statusCode).toBe(404);
  });

  it('a corrupt stored hash is a 500 that is logged, not a silent wrong-password', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const a = await app({
      logger: { level: 'error', stream },
      config: { passwordHash: 'garbage' },
    });
    const res = await login(a, 'whatever');
    expect(res.statusCode).toBe(500);
    expect(res.json().error).toBe('internal');
    expect(lines.length).toBeGreaterThan(0);
  });

  it('default-deny cannot be bypassed with percent-encoded paths', async () => {
    const a = await buildApp({ logger: false, config: await makeTestConfig() });
    apps.push(a);
    a.get('/api/secret', async () => ({ leaked: true }));
    await a.ready();
    const cookie = extractSessionCookie((await login(a, TEST_PASSWORD)).headers['set-cookie']);
    expect((await a.inject({ method: 'GET', url: '/api/secret' })).statusCode).toBe(401);
    for (const url of ['/%61pi/secret', '/api/%73ecret', '/%41pi/secret']) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(401);
      expect(res.body).not.toContain('leaked');
    }
    // Malformed escapes are rejected by Fastify itself before any route runs.
    expect((await a.inject({ method: 'GET', url: '/%zz/api' })).statusCode).toBe(400);
    // Double-encoded is decoded only once by the router, so it never reaches /api/secret.
    const twice = await a.inject({ method: 'GET', url: '/%2561pi/secret' });
    expect(twice.statusCode).toBe(404);
    expect(twice.body).not.toContain('leaked');
    // An encoded form of an allowlisted path gets no special public access.
    expect((await a.inject({ method: 'GET', url: '/%61pi/health' })).statusCode).toBe(401);
    expect((await a.inject({ method: 'GET', url: '/api/%68ealth' })).statusCode).toBe(401);
    // With a session the encoded path reaches the route, as before.
    const ok = await a.inject({ method: 'GET', url: '/%61pi/secret', headers: { cookie } });
    expect(ok.statusCode).toBe(200);
  });

  it('/api/health needs no session', async () => {
    const a = await app();
    const res = await a.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(204);
  });

  it('/api/health stays out of the request log; other routes are logged', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const a = await app({ logger: { level: 'info', stream } });
    await a.inject({ method: 'GET', url: '/api/health' });
    expect(lines.join('')).not.toContain('/api/health');
    await a.inject({ method: 'GET', url: '/api/auth/me' });
    expect(lines.join('')).toContain('/api/auth/me');
  });
});

describe('framing headers', () => {
  it('every response forbids framing (API, 401, 404)', async () => {
    const a = await app();
    for (const url of ['/api/health', '/api/containers', '/api/nope']) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['content-security-policy']).toBe("frame-ancestors 'none'");
    }
  });

  it('the web app and its static files forbid framing too', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sd-web-'));
    await writeFile(join(dir, 'index.html'), '<!doctype html>');
    await writeFile(join(dir, 'app.js'), '1');
    const a = await app({ config: { webDist: dir } });
    for (const url of ['/', '/minecraft', '/app.js']) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['content-security-policy']).toBe("frame-ancestors 'none'");
    }
  });
});

describe('origin check', () => {
  it('POST from a foreign Origin -> 403 bad_origin', async () => {
    const a = await app();
    const res = await login(a, TEST_PASSWORD, { origin: 'http://evil.test' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'bad_origin', message: 'Запит з недозволеного джерела' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('POST without Origin -> 403', async () => {
    const a = await app();
    const res = await a.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: TEST_PASSWORD },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('bad_origin');
  });

  it('applies to logout and to other mutating methods, not to GET', async () => {
    const { app: a, cookie } = await buildLoggedInApp();
    apps.push(a);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const res = await a.inject({ method, url: '/api/auth/logout', headers: { cookie } });
      expect(res.statusCode).toBe(403);
    }
    const get = await a.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(get.statusCode).toBe(204);
  });

  it('a wrong-origin attempt does not consume the login rate limit', async () => {
    const a = await app();
    for (let i = 0; i < 10; i++) await login(a, 'nope', { origin: 'http://evil.test' });
    expect((await login(a, TEST_PASSWORD)).statusCode).toBe(204);
  });
});

describe('static web', () => {
  it('serves index.html for SPA paths but never for /api paths', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sd-web-'));
    await writeFile(join(dir, 'index.html'), '<!doctype html><title>spa</title>');
    await writeFile(join(dir, 'app.js'), 'console.log(1)');
    const a = await app({ config: { webDist: dir } });

    const root = await a.inject({ method: 'GET', url: '/' });
    expect(root.statusCode).toBe(200);
    expect(root.body).toContain('spa');
    const deep = await a.inject({ method: 'GET', url: '/minecraft/console' });
    expect(deep.statusCode).toBe(200);
    expect(deep.body).toContain('spa');
    const asset = await a.inject({ method: 'GET', url: '/app.js' });
    expect(asset.body).toContain('console.log');
    const api = await a.inject({ method: 'GET', url: '/api/nope' });
    expect(api.statusCode).toBe(401); // /api is default-deny, never the SPA
    const encoded = await a.inject({ method: 'GET', url: '/%61pi/x' });
    expect(encoded.statusCode).toBe(401);
    expect(encoded.body).not.toContain('spa');
    const cookie = extractSessionCookie((await login(a, TEST_PASSWORD)).headers['set-cookie']);
    const encodedAuthed = await a.inject({ method: 'GET', url: '/%61pi/x', headers: { cookie } });
    expect(encodedAuthed.statusCode).toBe(404);
    expect(encodedAuthed.body).not.toContain('spa');
    expect(api.headers['content-type']).toContain('application/json');
  });

  it('serves nothing when webDist is null', async () => {
    const a = await app();
    expect((await a.inject({ method: 'GET', url: '/' })).statusCode).toBe(404);
  });
});
