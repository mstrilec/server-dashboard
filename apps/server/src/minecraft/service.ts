import { EventEmitter } from 'node:events';
import type { ContainerSummary, McState, McStatus, Player, TeleportRequest } from '@sd/shared';
import { ContainerNotFoundError, type ContainerService } from '../docker/containers.js';
import { DockerUnavailableError } from '../docker/errors.js';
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
      'The Minecraft container has not been created. On the server: cd ~/server-dashboard/deploy/minecraft && docker compose up -d',
    );
    this.name = 'McNotCreatedError';
  }
}

export class McPortBusyError extends Error {
  constructor() {
    super('Port 25588 is already in use: ./run.sh is probably running. Stop it and try again');
    this.name = 'McPortBusyError';
  }
}

export class McNotReadyError extends Error {
  constructor() {
    super('The server is still starting');
    this.name = 'McNotReadyError';
  }
}

const POLL_MS = 5_000;
/** A state older than this is refreshed before a command is allowed. */
const FRESH_MS = 6_000;
const STOP_TIMEOUT_SEC = 120;
/**
 * Hard bound for one poll (a hung docker call). Once it passes, the abandoned poll stops
 * issuing RCON commands.
 */
const POLL_TIMEOUT_MS = 30_000;
/** No new tps/per-player queries after this much of a poll; last known values are kept. */
const QUERY_DEADLINE_MS = 15_000;
const STARTING_WARN_MS = 5 * 60_000;
/** Consecutive failed RCON probes before a server that already answered counts as `starting`. */
const RCON_FAILS_TO_STARTING = 3;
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

/** Before the first successful Docker lookup, and while Docker cannot be reached. */
const UNKNOWN: McState = {
  status: 'unknown',
  containerId: null,
  startedAt: null,
  players: [],
  online: 0,
  max: null,
  tps: null,
  memoryBytes: null,
  memoryLimitBytes: null,
  rconProblem: null,
};
const MISSING: McState = { ...UNKNOWN, status: 'missing' };

/** Stops RCON queries of a poll that ran out of time or was abandoned. */
interface PollBudget {
  signal: AbortSignal;
  deadline: number;
}
const canQuery = (b: PollBudget) => !b.signal.aborted && Date.now() < b.deadline;

export class McService extends EventEmitter {
  private current: McState = UNKNOWN;
  private currentJson = JSON.stringify(UNKNOWN);
  private refreshedAt = 0;
  private inFlight: Promise<McState> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastDockerError: string | null = null;
  private lastRconError: string | null = null;
  private startingSince: number | null = null;
  private startingWarned = false;
  private rconAuthFailed = false;
  /** `id:startedAt` of the container run in which RCON last answered. */
  private rconAnsweredRun: string | null = null;
  private rconFailures = 0;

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
    if (this.current.status === 'unknown') throw new DockerUnavailableError();
    if (this.current.status !== 'running') throw new McNotReadyError();
    let output: string;
    try {
      output = stripFormatting(await this.deps.rcon.send(cmd)).trim();
    } catch (err) {
      this.deps.logger?.debug({ err }, 'rcon command failed');
      void this.refresh();
      throw new McNotReadyError();
    }
    this.emit('echo', [`[Panel] ${cmd}`, ...output.split(/\r?\n/).filter((l) => l.length > 0)]);
    return output;
  }

  private async poll(): Promise<McState> {
    const abort = new AbortController();
    const budget = { signal: abort.signal, deadline: Date.now() + QUERY_DEADLINE_MS };
    let next: McState;
    try {
      next = await this.withTimeout(this.build(budget), abort);
      this.lastDockerError = null;
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      if (msg !== this.lastDockerError) {
        this.deps.logger?.warn({ err }, 'minecraft state refresh failed');
      }
      this.lastDockerError = msg;
      // Docker unreachable: say so instead of a stale (or `missing`) state. Other failures
      // (a hung call) keep the last state, which is `unknown` until a lookup has succeeded.
      if (!(err instanceof DockerUnavailableError)) return this.current;
      next = UNKNOWN;
    }
    this.trackStarting(next.status);
    next = { ...next, rconProblem: this.rconProblem(next.status) };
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
  private withTimeout<T>(p: Promise<T>, abort: AbortController): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abort.abort(); // the abandoned poll must not keep queueing RCON commands
        reject(new Error('minecraft state refresh timed out'));
      }, POLL_TIMEOUT_MS);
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

  /** Hint shown on the Minecraft tab when `starting` may never end. */
  private rconProblem(status: McStatus): McState['rconProblem'] {
    if (status !== 'starting') return null;
    if (this.rconAuthFailed) return 'auth';
    return this.startingWarned ? 'slow' : null;
  }

  private async build(budget: PollBudget): Promise<McState> {
    const c = await this.deps.containers.findByKind('minecraft');
    if (!c) return MISSING;
    const base: McState = {
      ...UNKNOWN,
      containerId: c.id,
      startedAt: c.startedAt,
      memoryBytes: c.memoryBytes,
      memoryLimitBytes: this.deps.containers.memoryLimitBytes?.(c.id) ?? null,
    };
    const status = this.containerStatus(c);
    if (status !== 'running') return { ...base, status };
    return this.probe(base, `${c.id}:${c.startedAt}`, budget);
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

  /**
   * Container is up: ask the game over RCON. No answer means it is still booting, unless it
   * already answered in this container run: then lag is tolerated for a few polls and the
   * last known data is kept.
   */
  private async probe(base: McState, run: string, budget: PollBudget): Promise<McState> {
    let list: ReturnType<typeof parseList>;
    try {
      list = parseList(await this.deps.rcon.send('list'));
      this.lastRconError = null;
      this.rconAuthFailed = false;
    } catch (err) {
      this.rconAuthFailed = (err as { code?: unknown } | null)?.code === 'AUTH_FAILED';
      if (this.rconAuthFailed) {
        const msg = String((err as Error).message);
        if (msg !== this.lastRconError) {
          this.deps.logger?.warn({ err }, 'rcon authentication failed: check RCON_PASSWORD');
        }
        this.lastRconError = msg;
      }
      // Expected for 1-3 minutes after every start; not worth a log line each tick.
      this.deps.logger?.debug({ err }, 'rcon not answering yet');
      const prev = this.current;
      if (
        this.rconAnsweredRun === run &&
        prev.status === 'running' &&
        ++this.rconFailures < RCON_FAILS_TO_STARTING
      ) {
        const { players, online, max, tps } = prev;
        return { ...base, status: 'running', players, online, max, tps };
      }
      return { ...base, status: 'starting' };
    }
    this.rconAnsweredRun = run;
    this.rconFailures = 0;
    const known = new Map(this.current.players.map((p) => [p.name, p]));
    const [ops, tps] = await Promise.all([this.ops(), this.tps(budget)]);
    const players: Player[] = [];
    for (const name of list?.names ?? []) {
      players.push(await this.player(name, ops, budget, known.get(name)));
    }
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

  private async tps(budget: PollBudget): Promise<number | null> {
    if (!canQuery(budget)) return this.current.tps;
    try {
      return parseTps(await this.deps.rcon.send('neoforge tps'));
    } catch {
      return null;
    }
  }

  /** Past the poll's deadline, a player keeps the last known position and dimension. */
  private async player(
    name: string,
    ops: Set<string>,
    budget: PollBudget,
    known: Player | undefined,
  ): Promise<Player> {
    const player: Player = {
      name,
      op: ops.has(name.toLowerCase()),
      dimension: known?.dimension ?? null,
      pos: known?.pos ?? null,
    };
    try {
      assertNick(name); // never put an odd name from the game output into a command
    } catch {
      return player;
    }
    if (!canQuery(budget)) return player;
    try {
      player.pos = parsePos(await this.deps.rcon.send(`data get entity ${name} Pos`));
    } catch (err) {
      player.pos = null;
      this.deps.logger?.debug({ err, name }, 'player Pos query failed');
    }
    if (!canQuery(budget)) return player;
    try {
      player.dimension = parseDimension(
        await this.deps.rcon.send(`data get entity ${name} Dimension`),
      );
    } catch (err) {
      player.dimension = null;
      this.deps.logger?.debug({ err, name }, 'player Dimension query failed');
    }
    return player;
  }
}
