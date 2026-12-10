import { DOCKER_UNAVAILABLE_MESSAGE } from '@sd/shared';

/** The socket-proxy (or Docker behind it) cannot be reached. Routes answer 503. */
export class DockerUnavailableError extends Error {
  constructor(cause?: unknown) {
    super(DOCKER_UNAVAILABLE_MESSAGE, { cause });
    this.name = 'DockerUnavailableError';
  }
}

const CONNECTION_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EPIPE']);
/** HAProxy in the socket-proxy answers these when the Docker daemon behind it is gone. */
const PROXY_STATUS = new Set([502, 503, 504]);

export function isDockerConnectionError(err: unknown): boolean {
  if (err instanceof DockerUnavailableError) return true;
  const e = err as { code?: unknown; statusCode?: unknown; message?: unknown } | null;
  if (!e || typeof e !== 'object') return false;
  if (typeof e.code === 'string' && CONNECTION_CODES.has(e.code)) return true;
  if (typeof e.statusCode === 'number' && PROXY_STATUS.has(e.statusCode)) return true;
  return typeof e.message === 'string' && /socket hang up/i.test(e.message);
}

/** Runs a dockerode call; a connection failure becomes DockerUnavailableError. */
export async function dockerCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isDockerConnectionError(err)) {
      throw err instanceof DockerUnavailableError ? err : new DockerUnavailableError(err);
    }
    throw err;
  }
}
