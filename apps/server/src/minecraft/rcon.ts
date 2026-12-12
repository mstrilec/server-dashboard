import { Rcon as RconClient } from 'rcon-client';

export interface RconSendOptions {
  /** Overrides RCON_TIMEOUT_MS for this command (counted from when it is queued). */
  timeoutMs?: number;
}

export interface Rcon {
  send(cmd: string, opts?: RconSendOptions): Promise<string>;
  close(): Promise<void>;
}

export interface RconConfig {
  host: string;
  port: number;
  password: string;
}

/** Generous: a modpack under load can take several seconds to answer. */
export const RCON_TIMEOUT_MS = 10_000;

/**
 * Lazy RCON connection (the first `send` connects). rcon-client runs commands one at a
 * time. Any failure discards the client, so the next `send` starts from a fresh one;
 * its built-in reconnect/backoff is off so a dead server fails fast instead of queueing.
 */
export function createRcon(cfg: RconConfig): Rcon {
  let client: RconClient | null = null;

  const discard = (c: RconClient): void => {
    if (client === c) client = null;
    // end() may attempt one more connect; never make the caller wait for it.
    void c.end().catch(() => undefined);
  };

  return {
    async send(cmd, opts) {
      const c = (client ??= new RconClient({
        ...cfg,
        timeout: RCON_TIMEOUT_MS,
        connectTimeout: RCON_TIMEOUT_MS,
        reconnect: false,
      }));
      try {
        return await c.send(
          cmd,
          opts?.timeoutMs !== undefined ? { timeout: opts.timeoutMs } : undefined,
        );
      } catch (err) {
        discard(c);
        throw err;
      }
    },
    async close() {
      const c = client;
      client = null;
      await c?.end().catch(() => undefined);
    },
  };
}
