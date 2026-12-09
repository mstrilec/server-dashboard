import fastifySecureSession from '@fastify/secure-session';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';

declare module '@fastify/secure-session' {
  interface SessionData {
    authed: boolean;
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    requireSession: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export const SESSION_COOKIE = 'sd_session';
const UNAUTHORIZED = { error: 'unauthorized', message: 'Потрібно увійти' };
// /api/auth/me must stay reachable: it answers 401/204 itself.
const PUBLIC_API = new Set(['GET /api/health', 'POST /api/auth/login', 'GET /api/auth/me']);
const THIRTY_DAYS = 30 * 24 * 60 * 60;

export async function registerSession(app: FastifyInstance, config: Config): Promise<void> {
  await app.register(fastifySecureSession, {
    cookieName: SESSION_COOKIE,
    key: Buffer.from(config.sessionSecretHex, 'hex'),
    // The library's default expiry is one day; keep it in step with the cookie.
    expiry: THIRTY_DAYS,
    cookie: {
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      maxAge: THIRTY_DAYS,
    },
  });

  // `secure: 'auto'` is not supported by the cookie library, so decide per request.
  // request.protocol honours X-Forwarded-Proto only from the trusted proxy (trustProxy).
  app.addHook('onRequest', async (request) => {
    request.session.options({ secure: request.protocol === 'https' });
  });

  // Default-deny: every /api/* request needs a session except this allowlist.
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0]!;
    if (!path.startsWith('/api/') || PUBLIC_API.has(`${request.method} ${path}`)) return;
    if (request.session.get('authed') !== true) return reply.code(401).send(UNAUTHORIZED);
  });

  app.decorate('requireSession', async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.session.get('authed') !== true) {
      return reply.code(401).send(UNAUTHORIZED);
    }
  });
}
