import { EventEmitter } from 'node:events';
import type { McStatus, WorldPhase, WorldState } from '@sd/shared';
import { stripFormatting } from './parse.js';
import type { Rcon } from './rcon.js';

const POLL_MS = 30_000;

const CMD_DAYTIME = 'time query daytime';
const CMD_DAY = 'time query day';
const CMD_RAIN = 'execute if predicate {condition:"minecraft:weather_check",raining:true}';
const CMD_THUNDER = 'execute if predicate {condition:"minecraft:weather_check",thundering:true}';

const UNAVAILABLE: WorldState = {
  available: false,
  daytime: null,
  day: null,
  phase: null,
  weather: null,
};

// eslint-disable-next-line no-control-regex -- ANSI escape sequences start with ESC
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

function clean(s: string): string {
  return stripFormatting(s.replace(ANSI_RE, ''));
}

/** `The time is 16853` -> 16853. */
export function parseTimeQuery(s: string): number | null {
  const m = /The time is (\d+)/.exec(clean(s));
  return m ? Number(m[1]) : null;
}

/** `Test passed` -> true, `Test failed` -> false. */
export function parsePredicate(s: string): boolean | null {
  const t = clean(s);
  if (/Test passed/.test(t)) return true;
  if (/Test failed/.test(t)) return false;
  return null;
}

export function phaseOf(daytime: number): WorldPhase {
  if (daytime < 12000) return 'day';
  if (daytime < 13800) return 'sunset';
  if (daytime < 22200) return 'night';
  return 'sunrise';
}

export interface WorldServiceDeps {
  rcon: Rcon;
  mcStatus: () => McStatus;
  pollMs?: number;
  logger?: { warn(obj: unknown, msg: string): void };
}

const sameState = (a: WorldState, b: WorldState) =>
  a.available === b.available &&
  a.daytime === b.daytime &&
  a.day === b.day &&
  a.phase === b.phase &&
  a.weather === b.weather;

/**
 * Time of day and weather of the Minecraft world, over RCON. Queries go straight to
 * `rcon.send` (not McService.command), so they never show up in the panel console.
 */
export class WorldService extends EventEmitter {
  private current: WorldState = UNAVAILABLE;
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private failing = false;

  constructor(private readonly deps: WorldServiceDeps) {
    super();
  }

  state(): WorldState {
    return this.current;
  }

  startPolling(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), this.deps.pollMs ?? POLL_MS);
    this.timer.unref();
    void this.poll();
  }

  stopPolling(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async poll(): Promise<void> {
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      if (this.deps.mcStatus() !== 'running') {
        this.failing = false; // not an RCON failure: nothing to warn about
        this.set(UNAVAILABLE);
        return;
      }
      try {
        const next = await this.query();
        this.failing = false;
        this.set(next);
      } catch (err) {
        if (!this.failing) {
          this.failing = true;
          this.deps.logger?.warn({ err }, 'world query over RCON failed');
        }
        this.set(UNAVAILABLE);
      }
    } finally {
      this.inFlight = false;
    }
  }

  /** Sequential: rcon-client runs one command at a time anyway. Throws on any failure. */
  private async query(): Promise<WorldState> {
    const { rcon } = this.deps;
    const daytime = parseTimeQuery(await rcon.send(CMD_DAYTIME));
    const day = parseTimeQuery(await rcon.send(CMD_DAY));
    const raining = parsePredicate(await rcon.send(CMD_RAIN));
    const thundering = parsePredicate(await rcon.send(CMD_THUNDER));
    if (daytime === null || day === null || raining === null || thundering === null) {
      throw new Error('unexpected RCON answer to a world query');
    }
    return {
      available: true,
      daytime,
      day,
      phase: phaseOf(daytime),
      weather: thundering ? 'thunder' : raining ? 'rain' : 'clear',
    };
  }

  private set(next: WorldState): void {
    if (sameState(this.current, next)) return;
    this.current = next;
    this.emit('state', next);
  }
}
