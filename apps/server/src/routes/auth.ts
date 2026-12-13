import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { verifyPassword } from '../auth/password.js';
import type { Config } from '../config.js';

const LoginBody = z.object({ password: z.string().min(1).max(256) });

export async function registerAuthRoutes(app: FastifyInstance, config: Config): Promise<void> {
  await app.register(rateLimit, { global: false });

  // Polled by the Docker healthcheck every 30 s: keep it out of the request log.
  app.get('/api/health', { logLevel: 'silent' }, async (_req, reply) => reply.code(204).send());

  app.post(
    '/api/auth/login',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
          keyGenerator: (request: { ip: string }) => request.ip,
          errorResponseBuilder: () => ({
            statusCode: 429,
            error: 'too_many',
            message: 'Too many attempts. Try again in a minute',
          }),
        },
      },
    },
    async (request, reply) => {
      const body = LoginBody.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: 'bad_request', message: 'Password required' });
      }
      if (!(await verifyPassword(config.passwordHash, body.data.password))) {
        request.log.warn({ ip: request.ip }, 'failed login attempt');
        return reply.code(401).send({ error: 'bad_password', message: 'Wrong password' });
      }
      request.session.set('authed', true);
      return reply.code(204).send();
    },
  );

  app.post('/api/auth/logout', async (request, reply) => {
    request.session.delete();
    return reply.code(204).send();
  });

  app.get('/api/auth/me', { preHandler: app.requireSession }, async (_req, reply) =>
    reply.code(204).send(),
  );
}
