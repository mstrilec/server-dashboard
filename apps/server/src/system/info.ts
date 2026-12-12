import type { SystemInfo } from '@sd/shared';

export interface SystemInfoDeps {
  readFile(path: string): Promise<string>;
  dockerVersion(): Promise<string | null>;
  hostname(): string;
  timezone: string;
}

const KERNEL_PATH = '/proc/sys/kernel/osrelease';
const CACHE_MS = 10 * 60_000;

export async function readSystemInfo(deps: SystemInfoDeps): Promise<SystemInfo> {
  const [kernel, dockerVersion] = await Promise.all([
    deps.readFile(KERNEL_PATH).then(
      (s) => s.trim() || null,
      () => null,
    ),
    deps.dockerVersion().catch(() => null),
  ]);
  return {
    hostname: deps.hostname(),
    user: 'maksym',
    kernel,
    dockerVersion,
    timezone: deps.timezone,
  };
}

/** Host facts barely change, so cache the result (failures included) for 10 minutes. */
export function cachedSystemInfo(
  deps: SystemInfoDeps,
  now: () => number = Date.now,
): () => Promise<SystemInfo> {
  let cached: { at: number; value: Promise<SystemInfo> } | null = null;
  return () => {
    if (!cached || now() - cached.at >= CACHE_MS) {
      cached = { at: now(), value: readSystemInfo(deps) };
    }
    return cached.value;
  };
}
