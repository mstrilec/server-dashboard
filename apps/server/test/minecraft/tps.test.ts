import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { McStatus } from '@sd/shared';
import { parseTpsAll, TpsSampler } from '../../src/minecraft/tps.js';
import type { Rcon } from '../../src/minecraft/rcon.js';

const OUTPUT = [
  'Overworld: 20.000 TPS (2.036 ms/tick)',
  '\x1b[0mGlacio: 20.000 TPS (0.235 ms/tick)',
  '\x1b[0mundergarden:undergarden: 20.000 TPS (0.183 ms/tick)',
  '\x1b[0mMining Dimension: 20.000 TPS (0.166 ms/tick)',
  '\x1b[0miceandfire:dread_land: 20.000 TPS (0.164 ms/tick)',
].join('\n');

describe('parseTpsAll', () => {
  it('parses every dimension, keeping colons and spaces in names', () => {
    expect(parseTpsAll(OUTPUT)).toEqual([
      { dim: 'Overworld', tps: 20, mspt: 2.036 },
      { dim: 'Glacio', tps: 20, mspt: 0.235 },
      { dim: 'undergarden:undergarden', tps: 20, mspt: 0.183 },
      { dim: 'Mining Dimension', tps: 20, mspt: 0.166 },
      { dim: 'iceandfire:dread_land', tps: 20, mspt: 0.164 },
    ]);
  });

  it('handles entries glued together without a newline', () => {
    const glued =
      'Overworld: 19.500 TPS (51.000 ms/tick)\x1b[0mThe Other: 20.000 TPS (0.162 ms/tick)';
    expect(parseTpsAll(glued)).toEqual([
      { dim: 'Overworld', tps: 19.5, mspt: 51 },
      { dim: 'The Other', tps: 20, mspt: 0.162 },
    ]);
  });

  it('ignores lines that do not match', () => {
    expect(parseTpsAll('Unknown command\nOverall: nope')).toEqual([]);
    expect(parseTpsAll('')).toEqual([]);
  });
});

const MINUTE = 60_000;
const HOUR = 3_600_000;

function setup(opts: { status?: McStatus; send?: () => Promise<string> } = {}) {
  let status: McStatus = opts.status ?? 'running';
  let clock = 1_000_000_000;
  const send = vi.fn(opts.send ?? (async () => OUTPUT));
  const store = { recordTps: vi.fn(), pruneTps: vi.fn() };
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
  const sampler = new TpsSampler({
    rcon: { send } as unknown as Rcon,
    mcStatus: () => status,
    store,
    now: () => clock,
    logger,
  });
  return {
    sampler,
    send,
    store,
    logger,
    setStatus: (s: McStatus) => (status = s),
    advance: async (ms: number) => {
      clock += ms;
      await vi.advanceTimersByTimeAsync(ms);
    },
  };
}

describe('TpsSampler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does not sample immediately, then records Overworld and the worst dimension', async () => {
    const t = setup({
      send: async () =>
        'Overworld: 20.000 TPS (2.036 ms/tick)\n\x1b[0mGlacio: 12.500 TPS (80.000 ms/tick)',
    });
    t.sampler.start();
    expect(t.send).not.toHaveBeenCalled();
    await t.advance(MINUTE);
    expect(t.send).toHaveBeenCalledWith('neoforge tps');
    expect(t.store.recordTps).toHaveBeenCalledWith({
      at: 1_000_000_000 + MINUTE,
      tps: 20,
      mspt: 2.036,
      worstDim: 'Glacio',
      worstTps: 12.5,
    });
    t.sampler.stop();
  });

  it('breaks worst-TPS ties by highest mspt', async () => {
    const t = setup({
      send: async () =>
        'Overworld: 20.000 TPS (2.000 ms/tick)\n\x1b[0mA: 20.000 TPS (5.000 ms/tick)\n\x1b[0mB: 20.000 TPS (1.000 ms/tick)',
    });
    t.sampler.start();
    await t.advance(MINUTE);
    expect(t.store.recordTps.mock.calls[0]?.[0]).toMatchObject({ worstDim: 'A', worstTps: 20 });
    t.sampler.stop();
  });

  it('records nothing when Overworld is missing, and does not warn', async () => {
    const t = setup({ send: async () => 'Glacio: 20.000 TPS (0.235 ms/tick)' });
    t.sampler.start();
    await t.advance(MINUTE);
    expect(t.store.recordTps).not.toHaveBeenCalled();
    expect(t.logger.warn).not.toHaveBeenCalled();
    t.sampler.stop();
  });

  it('never touches RCON or the log while Minecraft is not running', async () => {
    const t = setup({ status: 'stopped' });
    t.sampler.start();
    await t.advance(5 * MINUTE);
    expect(t.send).not.toHaveBeenCalled();
    expect(t.store.recordTps).not.toHaveBeenCalled();
    expect(t.logger.debug).not.toHaveBeenCalled();
    expect(t.logger.info).not.toHaveBeenCalled();
    expect(t.logger.warn).not.toHaveBeenCalled();
    t.sampler.stop();
  });

  it('warns once for consecutive failures, again after a recovery', async () => {
    let fail = true;
    const t = setup({
      send: async () => {
        if (fail) throw new Error('rcon down');
        return OUTPUT;
      },
    });
    t.sampler.start();
    await t.advance(3 * MINUTE);
    expect(t.send).toHaveBeenCalledTimes(3);
    expect(t.logger.warn).toHaveBeenCalledTimes(1);
    fail = false;
    await t.advance(MINUTE);
    expect(t.store.recordTps).toHaveBeenCalledTimes(1);
    fail = true;
    await t.advance(MINUTE);
    expect(t.logger.warn).toHaveBeenCalledTimes(2);
    t.sampler.stop();
  });

  it('warns again for a failure after a stop/restart of Minecraft', async () => {
    const t = setup({
      send: async () => {
        throw new Error('rcon down');
      },
    });
    t.sampler.start();
    await t.advance(MINUTE);
    t.setStatus('stopped');
    await t.advance(MINUTE);
    t.setStatus('running');
    await t.advance(MINUTE);
    expect(t.logger.warn).toHaveBeenCalledTimes(2);
    t.sampler.stop();
  });

  it('survives failing store writes: warns once per failure streak and keeps sampling', async () => {
    const t = setup();
    let broken = true;
    t.store.recordTps.mockImplementation(() => {
      if (broken) throw new Error('SQLITE_BUSY');
    });
    t.sampler.start();
    await t.advance(3 * MINUTE);
    expect(t.send).toHaveBeenCalledTimes(3);
    expect(t.logger.warn).toHaveBeenCalledTimes(1);
    expect(t.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      'tps sample could not be stored',
    );
    broken = false;
    await t.advance(MINUTE);
    expect(t.logger.warn).toHaveBeenCalledTimes(1);
    broken = true;
    await t.advance(MINUTE);
    expect(t.logger.warn).toHaveBeenCalledTimes(2);
    t.sampler.stop();
  });

  it('a failing prune is caught too and retried on the next sample', async () => {
    const t = setup();
    t.store.pruneTps.mockImplementationOnce(() => {
      throw new Error('disk I/O error');
    });
    t.sampler.start();
    await t.advance(MINUTE);
    expect(t.logger.warn).toHaveBeenCalledTimes(1);
    await t.advance(MINUTE);
    expect(t.store.pruneTps).toHaveBeenCalledTimes(2);
    expect(t.store.recordTps).toHaveBeenCalledTimes(2);
    t.sampler.stop();
  });

  it('prunes 30 days back at most once an hour', async () => {
    const t = setup();
    t.sampler.start();
    await t.advance(MINUTE);
    expect(t.store.pruneTps).toHaveBeenCalledTimes(1);
    expect(t.store.pruneTps).toHaveBeenCalledWith(1_000_000_000 + MINUTE - 30 * 24 * HOUR);
    await t.advance(30 * MINUTE);
    expect(t.store.pruneTps).toHaveBeenCalledTimes(1);
    await t.advance(31 * MINUTE);
    expect(t.store.pruneTps).toHaveBeenCalledTimes(2);
    t.sampler.stop();
  });

  it('does not overlap a slow RCON call and stops cleanly', async () => {
    let release: (s: string) => void = () => {};
    const t = setup({ send: () => new Promise<string>((r) => (release = r)) });
    t.sampler.start();
    await t.advance(3 * MINUTE);
    expect(t.send).toHaveBeenCalledTimes(1);
    release(OUTPUT);
    await t.advance(0);
    t.sampler.stop();
    await t.advance(5 * MINUTE);
    expect(t.send).toHaveBeenCalledTimes(1);
  });
});
