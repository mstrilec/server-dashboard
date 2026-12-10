import Docker from 'dockerode';
import type { DockerStatsLike } from './stats.js';

/** Exactly the dockerode surface the dashboard uses, so tests can pass plain fakes. */
export interface DockerLike {
  listContainers(opts: { all: boolean }): Promise<
    Array<{
      Id: string;
      Names: string[];
      State: string;
      Status: string;
      Labels?: Record<string, string>;
    }>
  >;
  getContainer(id: string): {
    inspect(): Promise<{ State?: { StartedAt?: string; ExitCode?: number } }>;
    start(): Promise<unknown>;
    stop(opts?: { t?: number }): Promise<unknown>;
    restart(opts?: { t?: number }): Promise<unknown>;
    stats(opts: { stream: false }): Promise<
      DockerStatsLike & {
        memory_stats?: { usage?: number; limit?: number; stats?: { inactive_file?: number } };
      }
    >;
  };
  getEvents(opts: { filters: Record<string, string[]> }): Promise<NodeJS.ReadableStream>;
}

/** Daemon version, via the socket-proxy's allowed GET /version. */
export interface VersionDocker {
  version(): Promise<{ Version?: string }>;
}

/** The extra dockerode surface used for log streaming. */
export interface LogsDocker {
  getContainer(id: string): {
    inspect(): Promise<{ Config?: { Tty?: boolean } }>;
    logs(opts: {
      follow: true;
      stdout: true;
      stderr: true;
      tail?: number;
      since?: number;
    }): Promise<NodeJS.ReadableStream>;
  };
  modem: {
    demuxStream(
      stream: NodeJS.ReadableStream,
      stdout: NodeJS.WritableStream,
      stderr: NodeJS.WritableStream,
    ): void;
  };
}

export function createDocker(url: string): DockerLike & LogsDocker & VersionDocker {
  const u = new URL(url);
  return new Docker({
    host: u.hostname,
    port: Number(u.port || 2375),
    protocol: 'http',
  }) as unknown as DockerLike & LogsDocker & VersionDocker;
}
