import {
  ScheduleSettingsSchema,
  zonedParts,
  zonedToUtc,
  type McState,
  type McStatus,
  type RestartOutcome,
  type RestartResult,
  type SchedulePhase,
  type ScheduleSettings,
  type ScheduleState,
} from '@sd/shared';
import type { HistoryStore } from '../history/store.js';
import type { Rcon } from './rcon.js';
import type { McService } from './service.js';

const SEC = 1_000;
const MIN = 60 * SEC;
/** The countdown starts this long before T. */
const LEAD_MS = 5 * MIN;
/** No single timer waits longer than this: each hop re-reads the clock (sleep, clock jumps). */
const MAX_HOP_MS = 3_600_000;
/** A countdown step that fires later than this (machine slept) abandons the run. */
const LATE_MS = 30 * SEC;
const SAVE_TIMEOUT_MS = 60 * SEC;
/** Bound for the `mc.restart()` call itself (docker stop timeout is 120 s). */
const RESTART_CALL_MS = 5 * MIN;
const WAIT_TIMEOUT_MS = 15 * MIN;
const WAIT_POLL_MS = 5 * SEC;
const SAVED_MARK = 'Saved the game';

const SAY_5_MIN = 'Перезапуск сервера через 5 хвилин';
const SAY_1_MIN = 'Перезапуск сервера через 1 хвилину';
const SAY_10_SEC = 'Перезапуск через 10 секунд, зберігаю світ';
const SAY_CANCELLED = 'Перезапуск скасовано';

/** The server is definitely not up (a transient `unknown` is not one of these). */
const DOWN: ReadonlySet<McStatus> = new Set(['stopped', 'crashed', 'starting', 'missing']);
/** Down for good: after the save, these mean the owner (or a crash) took the server down. */
const STOPPED: ReadonlySet<McStatus> = new Set(['stopped', 'crashed', 'missing']);

/** The nearest moment `time` (HH:MM) in `tz` strictly later than `now + 5 min`. */
export function nextRunAt(time: string, now: number, tz: string): number {
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  const today = zonedParts(now, tz);
  for (let d = 0; d < 3; d++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + d));
    const at = zonedToUtc(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      hour,
      minute,
      tz,
    );
    if (at > now + LEAD_MS) return at;
  }
  throw new Error(`no run time found for ${time} in ${tz}`);
}

export interface RestartSchedulerDeps {
  store: Pick<HistoryStore, 'getSchedule' | 'setSchedule' | 'recordRestart' | 'lastRestart'>;
  mc: Pick<McService, 'state' | 'refresh' | 'restart' | 'on' | 'off'>;
  rcon: Rcon;
  tz: string;
  now?: () => number;
  logger?: {
    debug?(obj: unknown, msg: string): void;
    info(obj: unknown, msg: string): void;
    warn(obj: unknown, msg: string): void;
  };
}

/**
 * Nightly Minecraft restart: warnings in game from T−5 min, `save-all flush` at T, and a
 * restart only after the save succeeded. Every run has a generation number; `plan()` and
 * `stop()` bump it, so timers, listeners and awaited steps of an older run do nothing.
 */
export class RestartScheduler {
  private settings: ScheduleSettings;
  private next: number | null = null;
  private phase: SchedulePhase = 'idle';
  private lastResult: RestartResult | null = null;
  private started = false;
  private gen = 0;
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly listeners = new Set<(s: McState) => void>();

  constructor(private readonly deps: RestartSchedulerDeps) {
    this.settings = deps.store.getSchedule();
    // The last result outlives panel restarts and deploys: it is the newest `restart` event.
    try {
      this.lastResult = deps.store.lastRestart();
    } catch (err) {
      deps.logger?.warn({ err }, 'could not read the last restart result');
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.settings = this.deps.store.getSchedule();
    this.plan();
  }

  stop(): void {
    this.started = false;
    this.gen++;
    this.clear();
    this.phase = 'idle';
  }

  state(): ScheduleState {
    return {
      settings: this.settings,
      nextRunAt: this.next,
      phase: this.phase,
      lastResult: this.lastResult,
    };
  }

  /**
   * Validates and saves. Unchanged settings change nothing. Otherwise a countdown in progress
   * is cancelled (players are told); a save/restart in progress finishes first and the new
   * settings apply from the next run.
   */
  update(s: ScheduleSettings): ScheduleState {
    const settings = ScheduleSettingsSchema.parse(s);
    if (settings.enabled === this.settings.enabled && settings.time === this.settings.time) {
      return this.state();
    }
    this.deps.store.setSchedule(settings);
    this.settings = settings;
    if (this.started) {
      if (this.phase === 'countdown' && this.next !== null) {
        this.say(SAY_CANCELLED);
        this.finish(this.gen, this.next, 'cancelled_manual');
      } else if (this.phase === 'idle') {
        this.plan();
      }
    }
    return this.state();
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private live(gen: number): boolean {
    return this.started && gen === this.gen;
  }

  private clear(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const fn of this.listeners) this.deps.mc.off('state', fn);
    this.listeners.clear();
  }

  private timeout(fn: () => void, ms: number): NodeJS.Timeout {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    t.unref();
    this.timers.add(t);
    return t;
  }

  private listen(fn: (s: McState) => void): void {
    this.listeners.add(fn);
    this.deps.mc.on('state', fn);
  }

  private plan(): void {
    this.clear();
    const gen = ++this.gen;
    this.phase = 'idle';
    const { enabled, time } = this.settings;
    this.next = enabled ? nextRunAt(time, this.now(), this.deps.tz) : null;
    const at = this.next;
    if (at !== null) this.at(at - LEAD_MS, gen, () => void this.begin(gen, at));
  }

  /**
   * Runs `fn` once the clock reaches `when`, in hops of at most an hour. A step that comes
   * too late (sleep, clock jump) abandons the run instead of catching it up.
   */
  private at(when: number, gen: number, fn: () => void): void {
    const hop = (): void => {
      if (!this.live(gen)) return;
      const wait = when - this.now();
      if (wait > 0) {
        this.timeout(hop, Math.min(wait, MAX_HOP_MS));
      } else if (-wait > LATE_MS) {
        this.deps.logger?.warn({ at: this.next }, 'scheduled minecraft restart missed');
        this.plan();
      } else {
        fn();
      }
    };
    hop();
  }

  /**
   * McService only polls while someone watches the dashboard, so its cached state can be
   * stale or still `unknown` at night: every decision asks for a fresh one first. (`refresh()`
   * never throws and shares a poll already in flight; it emits `state` on a change.)
   */
  private async status(): Promise<McStatus> {
    await this.deps.mc.refresh().catch(() => undefined);
    return this.deps.mc.state().status;
  }

  /** T−5 min. */
  private async begin(gen: number, t: number): Promise<void> {
    const status = await this.status();
    if (!this.live(gen)) return;
    if (status !== 'running') {
      this.finish(gen, t, 'skipped_stopped');
      return;
    }
    this.phase = 'countdown';
    this.deps.logger?.info({ at: t }, 'scheduled minecraft restart: countdown started');
    this.listen((s) => {
      if (this.live(gen) && this.phase === 'countdown' && DOWN.has(s.status)) {
        this.finish(gen, t, 'cancelled_manual');
      }
    });
    this.say(SAY_5_MIN);
    this.at(t - MIN, gen, () => {
      void this.step(gen, t, () => {
        this.say(SAY_1_MIN);
        this.at(t - 10 * SEC, gen, () => {
          void this.step(gen, t, () => {
            this.say(SAY_10_SEC);
            this.at(t, gen, () => {
              void this.step(gen, t, () => void this.save(gen, t));
            });
          });
        });
      });
    });
  }

  /** A countdown step: runs `fn` unless a fresh state shows the server went down. */
  private async step(gen: number, t: number, fn: () => void): Promise<void> {
    const status = await this.status();
    if (!this.live(gen)) return; // also when the refresh's own `state` event cancelled the run
    if (DOWN.has(status)) this.finish(gen, t, 'cancelled_manual');
    else fn();
  }

  /** A failed warning never stops the countdown. */
  private say(text: string): void {
    void this.deps.rcon.send(`say ${text}`).catch((err: unknown) => {
      this.deps.logger?.debug?.({ err }, 'scheduled restart warning not sent');
    });
  }

  /** T: the restart happens only after a confirmed save. */
  private async save(gen: number, t: number): Promise<void> {
    this.phase = 'saving';
    let out: string | null = null;
    let error: unknown = null;
    try {
      // RCON's own timeout counts from queueing; the outer bound is a backstop.
      out = await this.bounded(
        this.deps.rcon.send('save-all flush', { timeoutMs: SAVE_TIMEOUT_MS }),
        SAVE_TIMEOUT_MS,
      );
    } catch (err) {
      error = err;
    }
    if (!this.live(gen)) return;
    if (out === null || !out.includes(SAVED_MARK)) {
      this.deps.logger?.warn({ err: error, out }, 'save-all flush failed; restart cancelled');
      this.say(SAY_CANCELLED);
      this.finish(gen, t, 'cancelled_save');
      return;
    }
    // The owner may have stopped the server while it saved: never bring it back.
    // (`starting` / `unknown` can be RCON busy with the save or a docker hiccup: go on.)
    const status = await this.status();
    if (!this.live(gen)) return;
    if (STOPPED.has(status)) {
      this.finish(gen, t, 'cancelled_manual');
      return;
    }
    await this.restart(gen, t);
  }

  /**
   * Success needs a down state seen after T and then `running`, so the pre-restart `running`
   * cannot count. The listener is attached before `restart()` is called; a fresh state is also
   * polled every 5 s in case an event is missed. A throwing `restart()` is logged and the wait goes on
   * (the container may still come back); if it never does, the run ends as `failed_timeout`.
   */
  private async restart(gen: number, t: number): Promise<void> {
    this.phase = 'restarting';
    this.clear(); // the countdown listener; manual state changes no longer cancel
    let sawDown = false;
    const check = (s: Pick<McState, 'status'>): void => {
      if (!this.live(gen)) return;
      if (DOWN.has(s.status)) sawDown = true;
      else if (s.status === 'running' && sawDown) {
        this.finish(gen, t, 'ok', Math.round((this.now() - t) / SEC));
      }
    };
    this.listen(check);
    this.deps.logger?.info({ at: t }, 'scheduled minecraft restart: restarting');
    try {
      await this.bounded(this.deps.mc.restart(), RESTART_CALL_MS);
    } catch (err) {
      this.deps.logger?.warn({ err }, 'minecraft restart call failed; waiting for the server');
    }
    if (!this.live(gen)) return;
    this.phase = 'waiting';
    const poll = async (): Promise<void> => {
      const status = await this.status();
      if (!this.live(gen)) return;
      check({ status });
      if (this.live(gen)) this.timeout(() => void poll(), WAIT_POLL_MS);
    };
    this.timeout(() => {
      if (!this.live(gen)) return;
      this.deps.logger?.warn({ at: t }, 'minecraft did not come back within 15 minutes');
      this.finish(gen, t, 'failed_timeout');
    }, WAIT_TIMEOUT_MS);
    await poll();
  }

  private bounded<T>(p: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
      timer.unref();
    });
    return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
  }

  /** Records the run's outcome (once: it bumps the generation) and plans the next one. */
  private finish(
    gen: number,
    t: number,
    outcome: RestartOutcome,
    durationSec: number | null = null,
  ): void {
    if (!this.live(gen)) return;
    const result: RestartResult = { at: t, outcome, durationSec };
    try {
      this.deps.store.recordRestart(result);
    } catch (err) {
      this.deps.logger?.warn({ err }, 'could not record the restart result');
    }
    this.lastResult = result;
    this.deps.logger?.info(result, 'scheduled minecraft restart finished');
    this.plan();
  }
}
