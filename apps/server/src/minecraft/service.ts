import { EventEmitter } from 'node:events';
import type { ContainerSummary, McState, McStatus, Player, TeleportRequest } from '@sd/shared';
import { ContainerNotFoundError, type ContainerService } from '../docker/containers.js';
import {
  assertNick,
  buildDeop,
  buildKick,
  buildOp,
  buildSay,
  buildTeleport,
  normalizeConsoleCommand,
} from './commands.js';
import { parseDimension, parseList, parsePos, parseTps, stripFormatting } from './parse.js';
import type { Rcon } from './rcon.js';

export class McNotCreatedError extends Error {
  constructor() {
    super(
      'Контейнер Minecraft не створено. На сервері: cd ~/server-dashboard/deploy/minecraft && docker compose up -d',
    );
    this.name = 'McNotCreatedError';
  }
}

export class McPortBusyError extends Error {
  constructor() {
    super('Порт 25588 уже зайнятий: мабуть, запущено ./run.sh. Зупини його і спробуй знову');
    this.name = 'McPortBusyError';
  }
}

export class McNotReadyError extends Error {
  constructor() {
    super('Сервер ще запускається');
    this.name = 'McNotReadyError';
  }
}

const POLL_MS = 5_000;
/** A state older than this is refreshed before a command is allowed. */
const FRESH_MS = 6_000;
const STOP_TIMEOUT_SEC = 120;
const POLL_TIMEOUT_MS = 15_000;
const STARTING_WARN_MS = 5 * 60_000;
const CLEAN_EXIT_CODES = [0, 143];

export interface McServiceDeps {
  containers: Pick<ContainerService, 'findByKind' | 'act'> & {
    memoryLimitBytes?(id: string): number | null;
  };
  rcon: Rcon;
  portInUse: (port: number) => Promise<boolean>;
  readOps: () => Promise<string[]>;
  mcPort: number;
  logger?: { debug(obj: unknown, msg: string): void; warn(obj: unknown, msg: string): void };
}

const EMPTY: McState = {
  status: 'missing',
  containerId: null,
  startedAt: null,
  players: [],
  online: 0,
  max: null,
  tps: null,
  memoryBytes: null,
  memoryLimitBytes: null,
};

export class McService extends EventEmitter {
  private current: McState = EMPTY;
  private currentJson = JSON.stringify(EMPTY);
  private refreshedAt = 0;
  private inFlight: Promise<McState> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastDockerError: string | null = null;
  private lastRconError: string | null = null;
  private startingSince: number | null = null;
  private startingWarned = false;

  constructor(private readonly deps: McServiceDeps) {
    super();
  }

  state(): McState {
    return this.current;
  }

  /** Never throws: a docker or RCON failure keeps/derives a state instead. Concurrent calls share one poll. */
  refresh(): Promise<McState> {
    this.inFlight ??= this.poll().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  startPolling(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.refresh(), POLL_MS);
    this.timer.unref();
    void this.refresh();
  }

  stopPolling(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async start(): Promise<void> {
    const c = await this.requireContainer();
    if (c.state !== 'running' && (await this.deps.portInUse(this.deps.mcPort))) {
      throw new McPortBusyError();
    }
    await this.act(c.id, 'start');
    await this.refresh();
  }

  stop(): Promise<void> {
    return this.shutdown('stop');
  }

  restart(): Promise<void> {
    return this.shutdown('restart');
  }

  async command(raw: string): Promise<string> {
    return this.exec(normalizeConsoleCommand(raw));
  }

  async teleport(req: TeleportRequest): Promise<string> {
    return this.exec(buildTeleport(req));
  }

  async op(nick: string): Promise<string> {
    return this.exec(buildOp(nick));
  }

  async deop(nick: string): Promise<string> {
    return this.exec(buildDeop(nick));
  }

  async kick(nick: string, reason?: string): Promise<string> {
    return this.exec(buildKick(nick, reason));
  }

  private async requireContainer(): Promise<ContainerSummary> {
    const c = await this.deps.containers.findByKind('minecraft');
    if (!c) throw new McNotCreatedError();
    return c;
  }

  /** The container can vanish between lookup and action. */
  private async act(
    id: string,
    action: 'start' | 'stop' | 'restart',
    opts?: { timeoutSec: number },
  ): Promise<void> {
    try {
      if (opts) await this.deps.containers.act(id, action, opts);
      else await this.deps.containers.act(id, action);
    } catch (err) {
      if (err instanceof ContainerNotFoundError) throw new McNotCreatedError();
      throw err;
    }
  }

  private async shutdown(action: 'stop' | 'restart'): Promise<void> {
    const c = await this.requireContainer();
    if (c.state === 'running') {
      // Courtesy notice only: RCON may be down or still starting.
      await this.deps.rcon.send(buildSay('Сервер зупиняється')).catch(() => undefined);
    }
    await this.act(c.id, action, { timeoutSec: STOP_TIMEOUT_SEC });
    await this.refresh();
  }

  /** `cmd` must already be validated/built by commands.ts. */
  private async exec(cmd: string): Promise<string> {
    if (this.current.status !== 'running' || Date.now() - this.refreshedAt > FRESH_MS) {
      await this.refresh();
    }
    if (this.current.status !== 'running') throw new McNotReadyError();
    let output: string;
    try {
      output = stripFormatting(await this.deps.rcon.send(cmd)).trim();
    } catch (err) {
      this.deps.logger?.debug({ err }, 'rcon command failed');
      void this.refresh();
      throw new McNotReadyError();
    }
    this.emit('echo', [`[Панель] ${cmd}`, ...output.split(/\r?\n/).filter((l) => l.length > 0)]);
    return output;
  }

  private async poll(): Promise<McState> {
    let next: McState;
    try {
      next = await this.withTimeout(this.build());
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      if (msg !== this.lastDockerError)
        this.deps.logger?.warn({ err }, 'minecraft state refresh failed');
      this.lastDockerError = msg;
      return this.current;
    }
    this.lastDockerError = null;
    this.trackStarting(next.status);
    this.refreshedAt = Date.now();
    const json = JSON.stringify(next);
    if (json !== this.currentJson) {
      this.current = next;
      this.currentJson = json;
      this.emit('state', next);
    }
    return this.current;
  }

  /** A hung docker call must not freeze the shared in-flight refresh. */
  private withTimeout<T>(p: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('minecraft state refresh timed out')),
        POLL_TIMEOUT_MS,
      );
    });
    p.catch(() => undefined); // the loser of the race must not become an unhandled rejection
    return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
  }

  /** Warns once if the server stays in `starting` for too long (e.g. RCON permanently broken). */
  private trackStarting(status: McStatus): void {
    if (status !== 'starting') {
      this.startingSince = null;
      this.startingWarned = false;
      return;
    }
    const now = Date.now();
    this.startingSince ??= now;
    if (!this.startingWarned && now - this.startingSince > STARTING_WARN_MS) {
      this.startingWarned = true;
      this.deps.logger?.warn(
        {},
        'minecraft has been in "starting" for over 5 minutes; check RCON settings',
      );
    }
  }

  private async build(): Promise<McState> {
    const c = await this.deps.containers.findByKind('minecraft');
    if (!c) return EMPTY;
    const base: McState = {
      ...EMPTY,
      containerId: c.id,
      startedAt: c.startedAt,
      memoryBytes: c.memoryBytes,
      memoryLimitBytes: this.deps.containers.memoryLimitBytes?.(c.id) ?? null,
    };
    const status = this.containerStatus(c);
    if (status !== 'running') return { ...base, status };
    return this.probe(base);
  }

  private containerStatus(c: ContainerSummary): McStatus | 'running' {
    switch (c.state) {
      case 'running':
      case 'paused':
        return 'running'; // pending the RCON probe
      case 'exited':
        return c.exitCode !== null && CLEAN_EXIT_CODES.includes(c.exitCode) ? 'stopped' : 'crashed';
      case 'restarting':
        return 'starting';
      case 'created':
        return 'stopped';
      default:
        return 'crashed';
    }
  }

  /** Container is up: ask the game over RCON. No answer means it is still booting. */
  private async probe(base: McState): Promise<McState> {
    let list: ReturnType<typeof parseList>;
    try {
      list = parseList(await this.deps.rcon.send('list'));
      this.lastRconError = null;
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code === 'AUTH_FAILED') {
        const msg = String((err as Error).message);
        if (msg !== this.lastRconError) {
          this.deps.logger?.warn({ err }, 'rcon authentication failed: check RCON_PASSWORD');
        }
        this.lastRconError = msg;
      }
      // Expected for 1-3 minutes after every start; not worth a log line each tick.
      this.deps.logger?.debug({ err }, 'rcon not answering yet');
      return { ...base, status: 'starting' };
    }
    const [ops, tps] = await Promise.all([this.ops(), this.tps()]);
    const players: Player[] = [];
    for (const name of list?.names ?? []) players.push(await this.player(name, ops));
    return {
      ...base,
      status: 'running',
      players,
      online: list?.online ?? 0,
      max: list?.max ?? null,
      tps,
    };
  }

  private async ops(): Promise<Set<string>> {
    try {
      return new Set((await this.deps.readOps()).map((n) => n.toLowerCase()));
    } catch {
      return new Set();
    }
  }

  private async tps(): Promise<number | null> {
    try {
      return parseTps(await this.deps.rcon.send('neoforge tps'));
    } catch {
      return null;
    }
  }

  private async player(name: string, ops: Set<string>): Promise<Player> {
    const player: Player = { name, op: ops.has(name.toLowerCase()), dimension: null, pos: null };
    try {
      assertNick(name); // never put an odd name from the game output into a command
    } catch {
      return player;
    }
    try {
      player.pos = parsePos(await this.deps.rcon.send(`data get entity ${name} Pos`));
    } catch (err) {
      this.deps.logger?.debug({ err, name }, 'player Pos query failed');
    }
    try {
      player.dimension = parseDimension(
        await this.deps.rcon.send(`data get entity ${name} Dimension`),
      );
    } catch (err) {
      this.deps.logger?.debug({ err, name }, 'player Dimension query failed');
    }
    return player;
  }
}
