import type { McStatus } from '@sd/shared';
import type { HistoryStore } from '../history/store.js';
import type { Rcon } from './rcon.js';

const INTERVAL_MS = 60_000;
const PRUNE_EVERY_MS = 3_600_000;
const KEEP_MS = 30 * 24 * 3_600_000;
const CMD_TPS = 'neoforge tps';

// eslint-disable-next-line no-control-regex -- ANSI escape sequences start with ESC
const ANSI_RE = /\u001b\[[0-9;]*m/g;
// A name runs up to `: <tps> TPS (...)`; it starts at a line start or right after the previous `)`.
const ENTRY_RE = /([^\n)]+?): (\d+(?:\.\d+)?) TPS \((\d+(?:\.\d+)?) ms\/tick\)/g;

export interface TpsEntry {
  dim: string;
  tps: number;
  mspt: number;
}

/** Output of `neoforge tps`: `Name: 20.000 TPS (1.894 ms/tick)`, one dimension per line. */
export function parseTpsAll(s: string): TpsEntry[] {
  const out: TpsEntry[] = [];
  for (const m of s.replace(ANSI_RE, '').matchAll(ENTRY_RE)) {
    const dim = (m[1] ?? '').trim();
    if (dim) out.push({ dim, tps: Number(m[2]), mspt: Number(m[3]) });
  }
  return out;
}

export interface TpsSamplerDeps {
  rcon: Rcon;
  mcStatus: () => McStatus;
  store: Pick<HistoryStore, 'recordTps' | 'pruneTps'>;
  intervalMs?: number;
  now?: () => number;
  logger?: {
    debug?(obj: unknown, msg: string): void;
    warn(obj: unknown, msg: string): void;
  };
}

/**
 * Once a minute, while Minecraft runs, asks `neoforge tps` over RCON and stores the Overworld
 * figures plus the worst dimension. Queries go straight to `rcon.send`, so they stay out of the
 * panel console; while Minecraft is not running nothing is sent and nothing is logged.
 */
export class TpsSampler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private failing = false;
  /** Store writes failing (locked or broken DB): warned once per streak, like RCON failures. */
  private storeFailing = false;
  private lastPrune: number | null = null;

  constructor(private readonly deps: TpsSamplerDeps) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** A timeout chain: the next wait starts only after the previous sample finished. */
  private schedule(): void {
    this.timer = setTimeout(() => {
      void this.sample()
        .catch((err: unknown) => this.deps.logger?.warn({ err }, 'tps sample failed'))
        .finally(() => {
          if (this.running) this.schedule();
        });
    }, this.deps.intervalMs ?? INTERVAL_MS);
    this.timer.unref();
  }

  private async sample(): Promise<void> {
    const { rcon, mcStatus, store, logger } = this.deps;
    if (mcStatus() !== 'running') {
      this.failing = false; // not an RCON failure: warn again on the first failure after a restart
      return;
    }
    let raw: string;
    try {
      raw = await rcon.send(CMD_TPS);
    } catch (err) {
      if (!this.failing) {
        this.failing = true;
        logger?.warn({ err }, 'tps query over RCON failed');
      }
      return;
    }
    this.failing = false;
    if (!this.running) return;

    const now = (this.deps.now ?? Date.now)();
    const entries = parseTpsAll(raw);
    const overworld = entries.find((e) => e.dim === 'Overworld');
    if (!overworld) {
      logger?.debug?.({ raw }, 'tps answer has no Overworld entry');
      return;
    }
    let worst = overworld;
    for (const e of entries) {
      if (e.tps < worst.tps || (e.tps === worst.tps && e.mspt > worst.mspt)) worst = e;
    }
    try {
      store.recordTps({
        at: now,
        tps: overworld.tps,
        mspt: overworld.mspt,
        worstDim: worst.dim,
        worstTps: worst.tps,
      });
      if (this.lastPrune === null || now - this.lastPrune >= PRUNE_EVERY_MS) {
        store.pruneTps(now - KEEP_MS);
        this.lastPrune = now;
      }
    } catch (err) {
      if (!this.storeFailing) {
        this.storeFailing = true;
        logger?.warn({ err }, 'tps sample could not be stored');
      }
      return;
    }
    this.storeFailing = false;
  }
}
