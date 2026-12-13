import type { FastifyReply, FastifyRequest } from 'fastify';

const stripSlash = (s: string) => s.replace(/\/+$/, '');

export function isAllowedOrigin(origin: string | undefined, allowed: string[]): boolean {
  if (!origin) return false;
  return allowed.some((a) => stripSlash(a) === origin);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Global onRequest hook factory: every state-changing request needs an allowed Origin. */
export function originGuard(allowed: string[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (SAFE_METHODS.has(request.method)) return;
    if (isAllowedOrigin(request.headers.origin, allowed)) return;
    return reply
      .code(403)
      .send({ error: 'bad_origin', message: 'Request from a disallowed origin' });
  };
}
