import type { ApiError } from '@sd/shared';

export const OFFLINE_MESSAGE = "Немає зв'язку з сервером";

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export function redirectToLogin(): void {
  if (window.location.pathname !== '/login') window.location.assign('/login');
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as Partial<ApiError>;
    if (typeof body.message === 'string' && body.message) return body.message;
  } catch {
    // not JSON (e.g. a proxy error page)
  }
  return OFFLINE_MESSAGE;
}

/**
 * JSON fetch against the dashboard API. Non-2xx throws ApiRequestError.
 * A 401 outside /api/auth/* means the session is gone: go to the login page.
 */
export async function api<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown } = {},
): Promise<T> {
  const hasBody = init.body !== undefined;
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: hasBody ? { 'content-type': 'application/json' } : undefined,
      body: hasBody ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiRequestError(0, OFFLINE_MESSAGE);
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) redirectToLogin();
    throw new ApiRequestError(res.status, await errorMessage(res));
  }
  const text = res.status === 204 ? '' : await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
