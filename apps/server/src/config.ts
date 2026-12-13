import { z } from 'zod';

export interface Config {
  port: number;
  host: string;
  passwordHash: string;
  sessionSecretHex: string;
  origins: string[];
  dockerUrl: string;
  rcon: { host: string; port: number; password: string };
  mcPort: number;
  mcDataDir: string;
  /**
   * Where the host's /etc/os-release is mounted (`<hostRoot>/etc/os-release`). OS name and disk
   * usage (statfs of that file = the host root filesystem) come from it; missing -> disk null.
   */
  hostRoot: string;
  dataDir: string;
  webDist: string | null;
  /** IANA zone shown in neofetch and used for schedules. */
  timezone: string;
  /** Zone of the timestamps in Minecraft's latest.log. */
  mcLogTz: string;
  /** SMART report JSON for the NVMe drive. */
  smartPath: string;
  /** Folder whose subfolders are Minecraft packs (read-only). */
  packsDir: string;
  /** Folder name of the pack that is running now; null when unset. */
  mcPack: string | null;
}

const port = z.coerce.number().int().min(1).max(65535);
const nonEmpty = z.string().min(1);

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
/** An IANA zone `Intl` knows; a typo would otherwise throw later, deep in scheduling or log parsing. */
const timeZone = (fallback: string) =>
  nonEmpty
    .refine(isTimeZone, {
      error: (issue) =>
        `unknown time zone "${String(issue.input)}" (an IANA name is required, e.g. Europe/Kyiv or UTC)`,
    })
    .default(fallback);

const EnvSchema = z.object({
  PORT: port.default(8090),
  DASHBOARD_PASSWORD_HASH: z
    .string()
    .regex(
      /^\$argon2(id|i|d)\$/,
      'must be an argon2 hash (starting with $argon2id$; check the escaping of $ in .env/compose)',
    ),
  SESSION_SECRET: z.string().regex(/^[0-9a-fA-F]{64}$/, 'must be 64 hex characters'),
  DASHBOARD_ORIGINS: nonEmpty,
  DOCKER_URL: nonEmpty.default('http://127.0.0.1:2375'),
  RCON_HOST: nonEmpty.default('127.0.0.1'),
  RCON_PORT: port.default(25575),
  RCON_PASSWORD: nonEmpty,
  MC_PORT: port.default(25588),
  MC_DATA_DIR: nonEmpty.default('/mc'),
  HOST_ROOT: nonEmpty.default('/host'),
  DATA_DIR: nonEmpty.default('/data'),
  WEB_DIST: z.string().optional(),
  TIMEZONE: timeZone('Europe/Kyiv'),
  MC_LOG_TZ: timeZone('UTC'),
  SMART_PATH: nonEmpty.default('/smart/nvme0.json'),
  PACKS_DIR: nonEmpty.default('/packs'),
  MC_PACK: z.string().optional(),
});

/** Throws one Error naming every missing or invalid variable. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  // Treat empty strings (e.g. `FOO=` in .env) as unset so defaults apply.
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== undefined && v !== ''),
  );
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const origins = e.DASHBOARD_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length === 0) {
    throw new Error('Invalid configuration:\n  DASHBOARD_ORIGINS: at least one origin is required');
  }
  return {
    port: e.PORT,
    host: '0.0.0.0',
    passwordHash: e.DASHBOARD_PASSWORD_HASH,
    sessionSecretHex: e.SESSION_SECRET,
    origins,
    dockerUrl: e.DOCKER_URL,
    rcon: { host: e.RCON_HOST, port: e.RCON_PORT, password: e.RCON_PASSWORD },
    mcPort: e.MC_PORT,
    mcDataDir: e.MC_DATA_DIR,
    hostRoot: e.HOST_ROOT,
    dataDir: e.DATA_DIR,
    webDist: e.WEB_DIST ?? null,
    timezone: e.TIMEZONE,
    mcLogTz: e.MC_LOG_TZ,
    smartPath: e.SMART_PATH,
    packsDir: e.PACKS_DIR,
    mcPack: e.MC_PACK?.trim() || null,
  };
}
