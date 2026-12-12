import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ScheduleStateSchema,
  type McStatus,
  type RestartResult,
  type ScheduleSettings,
} from '@sd/shared';
import { nextRunAt, RestartScheduler } from '../../src/minecraft/schedule.js';
import type { Rcon, RconSendOptions } from '../../src/minecraft/rcon.js';
import { buildLoggedInApp, buildTestApp } from '../helpers.js';

const TZ = 'Europe/Kyiv';
const SEC = 1_000;
const MIN = 60 * SEC;
/** 17:00 Kyiv, 10 Dec: the next 05:00 Kyiv is 03:00 UTC on 11 Dec. */
const NOW = Date.UTC(2026, 11, 10, 15, 0);
const T = Date.UTC(2026, 11, 11, 3, 0);
const DAY = 24 * 3600 * SEC;

/** Real answer of `rcon-cli "save-all flush"` on the server (step 23.5). */
const SAVED = 'Saving the game (this may take a moment!)\n\x1b[0mSaved the game\n\x1b[0m';

const SAY_5 = 'say Перезапуск сервера через 5 хвилин';
const SAY_1 = 'say Перезапуск сервера через 1 хвилину';
const SAY_10 = 'say Перезапуск через 10 секунд, зберігаю світ';
const SAY_CANCEL = 'say Перезапуск скасовано';
const SAVE = 'save-all flush';

describe('nextRunAt', () => {
  it('is the next 05:00 Kyiv', () => {
    expect(nextRunAt('05:00', Date.UTC(2026, 11, 10, 15, 0), TZ)).toBe(
      Date.UTC(2026, 11, 11, 3, 0),
    );
  });

  it('skips to the next day when less than 5 minutes are left', () => {
    // 04:57 Kyiv
    expect(nextRunAt('05:00', Date.UTC(2026, 11, 11, 2, 57), TZ)).toBe(
      Date.UTC(2026, 11, 12, 3, 0),
    );
    // exactly 5 minutes left is not enough either (strictly later than now + 5 min)
    expect(nextRunAt('05:00', Date.UTC(2026, 11, 11, 2, 55), TZ)).toBe(
      Date.UTC(2026, 11, 12, 3, 0),
    );
    expect(nextRunAt('05:00', Date.UTC(2026, 11, 11, 2, 54, 59), TZ)).toBe(
      Date.UTC(2026, 11, 11, 3, 0),
    );
  });

  it('a time skipped by the spring-forward gap lands an hour later', () => {
    // 28 March, 14:00 Kyiv; on 29 March 03:00 → 04:00, so 03:30 does not exist
    expect(nextRunAt('03:30', Date.UTC(2026, 2, 28, 12, 0), TZ)).toBe(Date.UTC(2026, 2, 29, 1, 30));
  });

  it('05:00 happens exactly once in the fall-back night of 25 October', () => {
    const first = nextRunAt('05:00', Date.UTC(2026, 9, 24, 12, 0), TZ);
    expect(first).toBe(Date.UTC(2026, 9, 25, 3, 0));
    // before the 04:00 → 03:00 shift (03:30 summer time) it is still the same moment
    expect(nextRunAt('05:00', Date.UTC(2026, 9, 25, 0, 30), TZ)).toBe(first);
    expect(nextRunAt('05:00', first, TZ)).toBe(Date.UTC(2026, 9, 26, 3, 0));
  });

  it('rolls over the end of a month and a year', () => {
    expect(nextRunAt('05:00', Date.UTC(2026, 11, 31, 12, 0), TZ)).toBe(Date.UTC(2027, 0, 1, 3, 0));
  });
});

class FakeMc extends EventEmitter {
  status: McStatus = 'running';
  restart = vi.fn(async () => {
    this.set('starting');
  });
  refresh = vi.fn(async () => this.state());
  state() {
    return { status: this.status };
  }
  /** Changes the status and emits `state`, as McService does after a poll. */
  set(status: McStatus): void {
    this.status = status;
    this.emit('state', this.state());
  }
}

/**
 * McService with nobody watching the dashboard: no polling, so `state()` (and `state`
 * events) change only when `refresh()` is called. `status` is the real server.
 */
class LazyMc extends FakeMc {
  cached: McStatus = 'unknown';
  override refresh = vi.fn(async () => {
    if (this.cached !== this.status) {
      this.cached = this.status;
      this.emit('state', this.state());
    }
    return this.state();
  });
  override state() {
    return { status: this.cached };
  }
  /** The real server changes; nobody notices until the next refresh. */
  override set(status: McStatus): void {
    this.status = status;
  }
}

interface Setup {
  mc: FakeMc;
  send: ReturnType<typeof vi.fn<(cmd: string, opts?: RconSendOptions) => Promise<string>>>;
  recordRestart: ReturnType<typeof vi.fn<(r: RestartResult) => void>>;
  setSchedule: ReturnType<typeof vi.fn<(s: ScheduleSettings) => void>>;
  logger: { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
  scheduler: RestartScheduler;
}

let current: RestartScheduler | null = null;

function setup(
  opts: {
    settings?: ScheduleSettings;
    send?: (cmd: string) => Promise<string>;
    mc?: FakeMc;
    lastRestart?: () => RestartResult | null;
  } = {},
): Setup {
  const mc = opts.mc ?? new FakeMc();
  const send = vi.fn<(cmd: string, opts?: RconSendOptions) => Promise<string>>(
    opts.send ?? (async (cmd) => (cmd === SAVE ? SAVED : '')),
  );
  const rcon: Rcon = { send, close: async () => undefined };
  let settings = opts.settings ?? { enabled: true, time: '05:00' };
  const recordRestart = vi.fn<(r: RestartResult) => void>();
  const setSchedule = vi.fn<(s: ScheduleSettings) => void>((s) => {
    settings = s;
  });
  const logger = { info: vi.fn(), warn: vi.fn() };
  const scheduler = new RestartScheduler({
    store: {
      getSchedule: () => settings,
      setSchedule,
      recordRestart,
      lastRestart: opts.lastRestart ?? (() => null),
    },
    mc: mc as unknown as ConstructorParameters<typeof RestartScheduler>[0]['mc'],
    rcon,
    tz: TZ,
    now: () => Date.now(),
    logger,
  });
  current = scheduler;
  return { mc, send, recordRestart, setSchedule, logger, scheduler };
}

const advanceTo = (at: number) => vi.advanceTimersByTimeAsync(at - Date.now());
const sent = (s: Setup) => s.send.mock.calls.map((c) => c[0]);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  current?.stop();
  current = null;
  vi.useRealTimers();
});

describe('RestartScheduler', () => {
  it('start() only plans the next run', async () => {
    const s = setup();
    s.scheduler.start();
    expect(s.scheduler.state()).toEqual({
      settings: { enabled: true, time: '05:00' },
      nextRunAt: T,
      phase: 'idle',
      lastResult: null,
    });
    expect(ScheduleStateSchema.parse(s.scheduler.state())).toBeTruthy();
    await advanceTo(T - 5 * MIN - 1);
    expect(s.send).not.toHaveBeenCalled();
  });

  it('seeds the last result from the store, so it survives a panel restart', async () => {
    const stored: RestartResult = { at: T - DAY, outcome: 'cancelled_save', durationSec: null };
    const s = setup({ lastRestart: () => stored });
    expect(s.scheduler.state().lastResult).toEqual(stored);
    s.scheduler.start();
    expect(s.scheduler.state().lastResult).toEqual(stored);
    await advanceTo(T);
    await advanceTo(T + 2 * MIN);
    s.mc.set('running');
    expect(s.scheduler.state().lastResult).toEqual({ at: T, outcome: 'ok', durationSec: 120 });
  });

  it('a store that cannot read the last result leaves it null and warns', () => {
    const s = setup({
      lastRestart: () => {
        throw new Error('db locked');
      },
    });
    expect(s.scheduler.state().lastResult).toBeNull();
    expect(s.logger.warn).toHaveBeenCalledTimes(1);
  });

  it('full sequence: three warnings, save, restart, ok with the duration from T', async () => {
    const s = setup();
    s.scheduler.start();

    await advanceTo(T - 5 * MIN);
    expect(sent(s)).toEqual([SAY_5]);
    expect(s.scheduler.state().phase).toBe('countdown');
    await advanceTo(T - MIN);
    expect(sent(s)).toEqual([SAY_5, SAY_1]);
    await advanceTo(T - 10 * SEC);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10]);
    expect(s.mc.restart).not.toHaveBeenCalled();

    await advanceTo(T);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE]);
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
    expect(s.scheduler.state().phase).toBe('waiting');

    await advanceTo(T + 3 * MIN);
    s.mc.set('running');
    const result = { at: T, outcome: 'ok', durationSec: 180 };
    expect(s.recordRestart).toHaveBeenCalledTimes(1);
    expect(s.recordRestart).toHaveBeenCalledWith(result);
    expect(s.scheduler.state()).toMatchObject({
      phase: 'idle',
      lastResult: result,
      nextRunAt: T + DAY,
    });
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
  });

  it('sends save-all flush with a 60 s RCON timeout', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T);
    expect(s.send).toHaveBeenCalledWith(SAVE, { timeoutMs: 60_000 });
  });

  it.each(['stopped', 'crashed', 'missing'] as const)(
    'server %s by the owner while saving → cancelled_manual, no restart, no say',
    async (status) => {
      const mc = new LazyMc();
      const s = setup({
        mc,
        send: async (cmd) => {
          if (cmd !== SAVE) return '';
          mc.set(status);
          return SAVED;
        },
      });
      s.scheduler.start();
      await advanceTo(T + 30 * MIN);
      expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE]);
      expect(mc.restart).not.toHaveBeenCalled();
      expect(s.recordRestart).toHaveBeenCalledTimes(1);
      expect(s.recordRestart).toHaveBeenCalledWith({
        at: T,
        outcome: 'cancelled_manual',
        durationSec: null,
      });
    },
  );

  it('"starting" right after the save (RCON busy) still restarts', async () => {
    const s = setup({
      send: async (cmd) => {
        if (cmd !== SAVE) return '';
        s.mc.set('starting');
        return SAVED;
      },
    });
    s.scheduler.start();
    await advanceTo(T);
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['throws', async () => Promise.reject(new Error('rcon down'))],
    ['answers without "Saved the game"', async () => 'Saving the game (this may take a moment!)\n'],
  ])('save-all flush %s → cancelled_save, no restart', async (_name, save) => {
    const s = setup({ send: async (cmd) => (cmd === SAVE ? save() : '') });
    s.scheduler.start();
    await advanceTo(T);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE, SAY_CANCEL]);
    expect(s.mc.restart).not.toHaveBeenCalled();
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'cancelled_save',
      durationSec: null,
    });
    expect(s.logger.warn).toHaveBeenCalled();
    expect(s.scheduler.state().nextRunAt).toBe(T + DAY);
  });

  it('save-all flush timing out after 60 s → cancelled_save, no restart', async () => {
    const s = setup({
      send: (cmd) => (cmd === SAVE ? new Promise<string>(() => undefined) : Promise.resolve('')),
    });
    s.scheduler.start();
    await advanceTo(T);
    expect(s.scheduler.state().phase).toBe('saving');
    await advanceTo(T + 60 * SEC - 1);
    expect(s.recordRestart).not.toHaveBeenCalled();
    await advanceTo(T + 60 * SEC);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE, SAY_CANCEL]);
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'cancelled_save',
      durationSec: null,
    });
    await advanceTo(T + 30 * MIN);
    expect(s.mc.restart).not.toHaveBeenCalled();
  });

  it('a failing say at T−5 does not stop the countdown', async () => {
    const s = setup({
      send: async (cmd) => {
        if (cmd === SAY_5) throw new Error('rcon hiccup');
        return cmd === SAVE ? SAVED : '';
      },
    });
    s.scheduler.start();
    await advanceTo(T);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE]);
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
  });

  it('not running at T−5 → skipped_stopped, nothing sent', async () => {
    const s = setup();
    s.mc.status = 'stopped';
    s.scheduler.start();
    await advanceTo(T - 5 * MIN);
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'skipped_stopped',
      durationSec: null,
    });
    await advanceTo(T + 30 * MIN);
    expect(s.send).not.toHaveBeenCalled();
    expect(s.mc.restart).not.toHaveBeenCalled();
    expect(s.recordRestart).toHaveBeenCalledTimes(1);
    expect(s.scheduler.state()).toMatchObject({ phase: 'idle', nextRunAt: T + DAY });
  });

  it('mc stopped at T−3 → cancelled_manual, no save, no say', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T - 3 * MIN);
    s.mc.set('stopped');
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'cancelled_manual',
      durationSec: null,
    });
    // the owner starts it again before T: the cancelled run must stay cancelled
    s.mc.set('running');
    await advanceTo(T + 30 * MIN);
    expect(sent(s)).toEqual([SAY_5]);
    expect(s.mc.restart).not.toHaveBeenCalled();
    expect(s.recordRestart).toHaveBeenCalledTimes(1);
    expect(s.scheduler.state().nextRunAt).toBe(T + DAY);
  });

  it('a transient "unknown" during the countdown does not cancel', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T - 3 * MIN);
    s.mc.set('unknown');
    await advanceTo(T - 2 * MIN);
    s.mc.set('running');
    await advanceTo(T);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE]);
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
  });

  it('"unknown" at T still tries the save', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T - 3 * MIN);
    s.mc.set('unknown');
    await advanceTo(T);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE]);
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
  });

  it('not running again within 15 minutes → failed_timeout', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T);
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
    await advanceTo(T + 15 * MIN - 1);
    expect(s.recordRestart).not.toHaveBeenCalled();
    await advanceTo(T + 15 * MIN);
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'failed_timeout',
      durationSec: null,
    });
    expect(s.logger.warn).toHaveBeenCalled();
    // a late start is not counted twice
    s.mc.set('running');
    expect(s.recordRestart).toHaveBeenCalledTimes(1);
    expect(s.scheduler.state()).toMatchObject({ phase: 'idle', nextRunAt: T + DAY });
  });

  it('a stale "running" (never seen down after the restart) is not ok', async () => {
    const s = setup();
    s.mc.restart.mockImplementation(async () => {
      // state not refreshed yet: still the pre-restart "running"
      s.mc.emit('state', s.mc.state());
    });
    s.scheduler.start();
    await advanceTo(T + 15 * MIN);
    expect(s.recordRestart).toHaveBeenCalledTimes(1);
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'failed_timeout',
      durationSec: null,
    });
  });

  it('notices "running" by polling state() when no event arrives', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T + 2 * MIN);
    s.mc.status = 'running'; // no event
    await advanceTo(T + 2 * MIN + 5 * SEC);
    expect(s.recordRestart).toHaveBeenCalledWith({ at: T, outcome: 'ok', durationSec: 125 });
  });

  it('counts a down state seen while restart() is still running', async () => {
    const s = setup();
    let finish!: () => void;
    s.mc.restart.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          s.mc.set('stopped');
          finish = () => {
            s.mc.status = 'running'; // came back before restart() returned, no further event
            resolve();
          };
        }),
    );
    s.scheduler.start();
    await advanceTo(T);
    expect(s.scheduler.state().phase).toBe('restarting');
    await advanceTo(T + 90 * SEC);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.recordRestart).toHaveBeenCalledWith({ at: T, outcome: 'ok', durationSec: 90 });
  });

  it('restart() throwing is logged and the scheduler still waits for the server', async () => {
    const s = setup();
    s.mc.restart.mockImplementation(async () => {
      s.mc.set('starting');
      throw new Error('docker timeout');
    });
    s.scheduler.start();
    await advanceTo(T);
    expect(s.logger.warn).toHaveBeenCalled();
    expect(s.scheduler.state().phase).toBe('waiting');
    await advanceTo(T + 4 * MIN);
    s.mc.set('running');
    expect(s.recordRestart).toHaveBeenCalledWith({ at: T, outcome: 'ok', durationSec: 240 });
  });

  it('restart() throwing with the server untouched ends as failed_timeout', async () => {
    const s = setup();
    s.mc.restart.mockRejectedValue(new Error('container not created'));
    s.scheduler.start();
    await advanceTo(T + 15 * MIN);
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'failed_timeout',
      durationSec: null,
    });
  });

  it('panel restart mid-countdown (04:57): next run is tomorrow, no restart tonight', async () => {
    // The old process was in its countdown and died; a new one starts at 04:57 Kyiv.
    vi.setSystemTime(Date.UTC(2026, 11, 11, 2, 57));
    const s = setup();
    s.scheduler.start();
    expect(s.scheduler.state()).toMatchObject({
      phase: 'idle',
      nextRunAt: Date.UTC(2026, 11, 12, 3, 0),
    });
    await advanceTo(Date.UTC(2026, 11, 11, 4, 0));
    expect(s.mc.restart).not.toHaveBeenCalled();
    expect(s.send).not.toHaveBeenCalled();
    expect(s.recordRestart).not.toHaveBeenCalled();
  });

  it('stop() mid-countdown: nothing more is sent or recorded', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T - 3 * MIN);
    s.scheduler.stop();
    s.mc.set('stopped');
    await advanceTo(T + DAY);
    expect(sent(s)).toEqual([SAY_5]);
    expect(s.mc.restart).not.toHaveBeenCalled();
    expect(s.recordRestart).not.toHaveBeenCalled();
  });

  it('stop() while saving or waiting: in-flight steps become no-ops', async () => {
    let save!: (v: string) => void;
    const s = setup({
      send: (cmd) =>
        cmd === SAVE
          ? new Promise<string>((resolve) => {
              save = resolve;
            })
          : Promise.resolve(''),
    });
    s.scheduler.start();
    await advanceTo(T);
    s.scheduler.stop();
    save(SAVED);
    await advanceTo(T + 20 * MIN);
    expect(s.mc.restart).not.toHaveBeenCalled();
    expect(s.recordRestart).not.toHaveBeenCalled();

    const w = setup();
    vi.setSystemTime(NOW);
    w.scheduler.start();
    await advanceTo(T + MIN);
    expect(w.scheduler.state().phase).toBe('waiting');
    w.scheduler.stop();
    w.mc.set('running');
    await advanceTo(T + 20 * MIN);
    expect(w.recordRestart).not.toHaveBeenCalled();
  });

  it('update() saves and replans; enabled: false → nextRunAt null', async () => {
    const s = setup();
    s.scheduler.start();
    const st = s.scheduler.update({ enabled: true, time: '06:30' });
    expect(s.setSchedule).toHaveBeenCalledWith({ enabled: true, time: '06:30' });
    expect(st).toMatchObject({
      settings: { enabled: true, time: '06:30' },
      nextRunAt: Date.UTC(2026, 11, 11, 4, 30),
    });
    expect(s.scheduler.update({ enabled: false, time: '06:30' })).toMatchObject({
      nextRunAt: null,
      phase: 'idle',
    });
    await advanceTo(T + 2 * DAY);
    expect(s.send).not.toHaveBeenCalled();
  });

  it('update() rejects an invalid time', () => {
    const s = setup();
    expect(() => s.scheduler.update({ enabled: true, time: '25:00' })).toThrow();
    expect(s.setSchedule).not.toHaveBeenCalled();
  });

  it('a changed time during the countdown cancels it (players told) and replans', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T - 2 * MIN);
    const st = s.scheduler.update({ enabled: true, time: '05:30' });
    expect(sent(s)).toEqual([SAY_5, SAY_CANCEL]);
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'cancelled_manual',
      durationSec: null,
    });
    expect(st).toMatchObject({ phase: 'idle', nextRunAt: T + 30 * MIN });
    await advanceTo(T + 10 * MIN);
    expect(sent(s)).toEqual([SAY_5, SAY_CANCEL]);
    expect(s.mc.restart).not.toHaveBeenCalled();
  });

  it('unchanged settings during the countdown do not cancel it', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T - 2 * MIN);
    expect(s.scheduler.update({ enabled: true, time: '05:00' })).toMatchObject({
      phase: 'countdown',
      nextRunAt: T,
    });
    await advanceTo(T);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE]);
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
    expect(s.recordRestart).not.toHaveBeenCalled();
  });

  it('update() while waiting does not interrupt the restart; the new time applies next', async () => {
    const s = setup();
    s.scheduler.start();
    await advanceTo(T + MIN);
    expect(s.scheduler.update({ enabled: true, time: '06:00' }).phase).toBe('waiting');
    await advanceTo(T + 2 * MIN);
    s.mc.set('running');
    expect(s.recordRestart).toHaveBeenCalledWith({ at: T, outcome: 'ok', durationSec: 120 });
    expect(s.scheduler.state().nextRunAt).toBe(Date.UTC(2026, 11, 11, 4, 0)); // 06:00 the same morning
    expect(s.mc.restart).toHaveBeenCalledTimes(1);
  });

  it('a run missed while the machine slept is not caught up', async () => {
    const s = setup();
    s.scheduler.start();
    // the clock jumps past T without the timers having run (sleep / clock change)
    vi.setSystemTime(T + 2 * 3600 * SEC);
    await vi.advanceTimersByTimeAsync(3600 * SEC);
    expect(s.send).not.toHaveBeenCalled();
    expect(s.mc.restart).not.toHaveBeenCalled();
    expect(s.scheduler.state()).toMatchObject({ phase: 'idle', nextRunAt: T + DAY });
  });
});

describe('RestartScheduler: state only fresh after refresh() (nobody watching)', () => {
  it('a full run succeeds', async () => {
    const mc = new LazyMc();
    const s = setup({ mc });
    s.scheduler.start();
    await advanceTo(T);
    expect(sent(s)).toEqual([SAY_5, SAY_1, SAY_10, SAVE]);
    expect(mc.restart).toHaveBeenCalledTimes(1);
    expect(s.scheduler.state().phase).toBe('waiting');
    await advanceTo(T + 178 * SEC);
    mc.set('running');
    await advanceTo(T + 180 * SEC);
    expect(s.recordRestart).toHaveBeenCalledTimes(1);
    expect(s.recordRestart).toHaveBeenCalledWith({ at: T, outcome: 'ok', durationSec: 180 });
    expect(mc.listenerCount('state')).toBe(0);
  });

  it('a stopped server at T−5 still gives skipped_stopped', async () => {
    const mc = new LazyMc();
    mc.status = 'stopped'; // cached state is still 'unknown'
    const s = setup({ mc });
    s.scheduler.start();
    await advanceTo(T - 5 * MIN);
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'skipped_stopped',
      durationSec: null,
    });
    expect(s.send).not.toHaveBeenCalled();
  });

  it('a stop between countdown steps is seen at the next step', async () => {
    const mc = new LazyMc();
    const s = setup({ mc });
    s.scheduler.start();
    await advanceTo(T - 3 * MIN);
    mc.set('stopped'); // no event: nobody polls
    await advanceTo(T - MIN);
    expect(s.recordRestart).toHaveBeenCalledWith({
      at: T,
      outcome: 'cancelled_manual',
      durationSec: null,
    });
    await advanceTo(T + 30 * MIN);
    expect(sent(s)).toEqual([SAY_5]);
    expect(mc.restart).not.toHaveBeenCalled();
  });
});

describe('schedule routes', () => {
  let close: (() => Promise<void>) | null = null;
  beforeEach(() => {
    vi.useRealTimers(); // argon2 and fastify need real timers
  });
  afterEach(async () => {
    await close?.();
    close = null;
  });

  it('GET returns the state; PUT saves and returns it', async () => {
    const s = setup();
    s.scheduler.start();
    const { app, cookie, headers } = await buildLoggedInApp({ schedule: s.scheduler });
    close = () => app.close();

    const get = await app.inject({
      method: 'GET',
      url: '/api/minecraft/schedule',
      headers: { cookie },
    });
    expect(get.statusCode).toBe(200);
    expect(ScheduleStateSchema.parse(get.json())).toEqual(s.scheduler.state());

    const put = await app.inject({
      method: 'PUT',
      url: '/api/minecraft/schedule',
      headers,
      payload: { enabled: false, time: '04:15' },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({
      settings: { enabled: false, time: '04:15' },
      nextRunAt: null,
    });
    expect(s.setSchedule).toHaveBeenCalledWith({ enabled: false, time: '04:15' });
  });

  it('PUT with time 25:00 → 400 with the Ukrainian message', async () => {
    const s = setup();
    const { app, headers } = await buildLoggedInApp({ schedule: s.scheduler });
    close = () => app.close();
    const res = await app.inject({
      method: 'PUT',
      url: '/api/minecraft/schedule',
      headers,
      payload: { enabled: true, time: '25:00' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'bad_request', message: 'Час має бути у форматі ГГ:ХХ' });
    expect(s.setSchedule).not.toHaveBeenCalled();
  });

  it('PUT without an Origin → 403', async () => {
    const s = setup();
    const { app, cookie } = await buildLoggedInApp({ schedule: s.scheduler });
    close = () => app.close();
    const res = await app.inject({
      method: 'PUT',
      url: '/api/minecraft/schedule',
      headers: { cookie },
      payload: { enabled: false, time: '05:00' },
    });
    expect(res.statusCode).toBe(403);
    expect(s.setSchedule).not.toHaveBeenCalled();
  });

  it('401 without a session', async () => {
    const s = setup();
    const app = await buildTestApp({ schedule: s.scheduler });
    close = () => app.close();
    const res = await app.inject({ method: 'GET', url: '/api/minecraft/schedule' });
    expect(res.statusCode).toBe(401);
  });
});
