import type { ContainerSummary } from '@sd/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContainerNotFoundError } from '../../src/docker/containers.js';
import { DockerUnavailableError } from '../../src/docker/errors.js';
import { InvalidInputError } from '../../src/minecraft/commands.js';
import {
  McNotCreatedError,
  McNotReadyError,
  McPortBusyError,
  McService,
} from '../../src/minecraft/service.js';
import { buildLoggedInApp, buildTestApp, TEST_ORIGIN } from '../helpers.js';

const MC_ID = 'mc1';

function container(over: Partial<ContainerSummary> = {}): ContainerSummary {
  return {
    id: MC_ID,
    name: 'minecraft',
    project: null,
    service: null,
    state: 'running',
    status: 'Up',
    startedAt: '2026-12-09T10:00:00Z',
    exitCode: null,
    memoryBytes: 3_000,
    cpuPercent: null,
    rxBps: null,
    txBps: null,
    protected: false,
    kind: 'minecraft',
    ...over,
  };
}

type Handler = (cmd: string) => string | Promise<string>;

function setup(
  opts: {
    container?: ContainerSummary | null;
    rcon?: Handler;
    portInUse?: boolean;
    ops?: string[] | Error;
    logger?: { debug: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
  } = {},
) {
  const sent: string[] = [];
  const state = { container: opts.container === undefined ? container() : opts.container };
  const handler: Handler =
    opts.rcon ??
    ((cmd) => {
      if (cmd === 'list') return 'There are 0 of a max of 20 players online: ';
      return '';
    });
  const rcon = {
    send: vi.fn(async (cmd: string) => {
      sent.push(cmd);
      return handler(cmd);
    }),
    close: vi.fn(async () => undefined),
  };
  const containers = {
    findByKind: vi.fn(async () => state.container),
    act: vi.fn(async () => undefined),
    memoryLimitBytes: vi.fn(() => 8_000),
  };
  const portInUse = vi.fn(async () => opts.portInUse ?? false);
  const readOps = vi.fn(async () => {
    if (opts.ops instanceof Error) throw opts.ops;
    return opts.ops ?? [];
  });
  const mc = new McService({
    containers: containers as never,
    rcon,
    portInUse,
    readOps,
    mcPort: 25588,
    ...(opts.logger ? { logger: opts.logger } : {}),
  });
  return { mc, rcon, containers, portInUse, readOps, sent, state };
}

const refuse: Handler = () => {
  throw new Error('ECONNREFUSED');
};

afterEach(() => vi.useRealTimers());

describe('McService status', () => {
  it('missing container -> missing', async () => {
    const { mc } = setup({ container: null });
    expect((await mc.refresh()).status).toBe('missing');
  });

  it('exited 0/143 -> stopped, other exit codes -> crashed', async () => {
    for (const [code, want] of [
      [0, 'stopped'],
      [143, 'stopped'],
      [1, 'crashed'],
      [137, 'crashed'],
    ] as const) {
      const { mc } = setup({ container: container({ state: 'exited', exitCode: code }) });
      expect((await mc.refresh()).status).toBe(want);
    }
  });

  it('running but RCON unavailable -> starting; commands refused without any rcon command', async () => {
    const { mc, sent } = setup({ rcon: refuse });
    expect((await mc.refresh()).status).toBe('starting');
    await expect(mc.command('list')).rejects.toBeInstanceOf(McNotReadyError);
    await expect(mc.op('Alex')).rejects.toBeInstanceOf(McNotReadyError);
    expect(sent.every((c) => c === 'list')).toBe(true);
  });

  it('a docker failure keeps the last state and does not throw', async () => {
    const { mc, containers } = setup();
    expect((await mc.refresh()).status).toBe('running');
    containers.findByKind.mockRejectedValueOnce(new Error('docker down'));
    expect((await mc.refresh()).status).toBe('running');
  });

  it('running with RCON answering builds players, op flags, tps, memory', async () => {
    const { mc } = setup({
      ops: ['alex'],
      rcon: (cmd) => {
        if (cmd === 'list') return 'There are 2 of a max of 20 players online: Alex, Steve_02';
        if (cmd === 'data get entity Alex Pos')
          return 'Alex has the following entity data: [1.5d, 64.0d, -3.25d]';
        if (cmd === 'data get entity Alex Dimension')
          return 'Alex has the following entity data: "minecraft:the_nether"';
        if (cmd === 'data get entity Steve_02 Pos') throw new Error('boom'); // one failure must not drop the poll
        if (cmd === 'data get entity Steve_02 Dimension')
          return 'Steve_02 has the following entity data: "minecraft:overworld"';
        if (cmd === 'neoforge tps') return 'Overall: Mean tick time: 10.0 ms. Mean TPS: 20.0';
        return '';
      },
    });
    const s = await mc.refresh();
    expect(s.status).toBe('running');
    expect(s.online).toBe(2);
    expect(s.max).toBe(20);
    expect(s.players).toEqual([
      { name: 'Alex', op: true, dimension: 'minecraft:the_nether', pos: { x: 1, y: 64, z: -4 } },
      { name: 'Steve_02', op: false, dimension: 'minecraft:overworld', pos: null },
    ]);
    expect(s.tps).toBe(20);
    expect(s.memoryBytes).toBe(3_000);
    expect(s.memoryLimitBytes).toBe(8_000);
    expect(s.containerId).toBe(MC_ID);
    expect(s.startedAt).toBe('2026-12-09T10:00:00Z');
  });

  it('unreadable ops.json and failing tps are tolerated', async () => {
    const { mc } = setup({
      ops: new Error('ENOENT'),
      rcon: (cmd) => {
        if (cmd === 'neoforge tps') throw new Error('x');
        return 'There are 1 of a max of 20 players online: Alex';
      },
    });
    const s = await mc.refresh();
    expect(s.status).toBe('running');
    expect(s.tps).toBeNull();
    expect(s.players[0]).toMatchObject({ name: 'Alex', op: false });
  });

  it('emits state only on change', async () => {
    const { mc } = setup();
    const seen: unknown[] = [];
    mc.on('state', (s) => seen.push(s));
    await mc.refresh();
    await mc.refresh();
    await mc.refresh();
    expect(seen).toHaveLength(1);
  });

  it('concurrent refreshes share one poll', async () => {
    const { mc, sent } = setup();
    await Promise.all([mc.refresh(), mc.refresh(), mc.refresh()]);
    expect(sent.filter((c) => c === 'list')).toHaveLength(1);
  });

  it('polling ticks every 5s, does not overlap, and stops', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { mc, sent } = setup({
      rcon: async (cmd) => {
        if (cmd === 'list') {
          await gate;
          return 'There are 0 of a max of 20 players online: ';
        }
        return '';
      },
    });
    mc.startPolling();
    mc.startPolling(); // idempotent
    await vi.advanceTimersByTimeAsync(12_000); // stuck on the first tick (under the 15 s poll timeout)
    expect(sent.filter((c) => c === 'list')).toHaveLength(1);
    release();
    await vi.advanceTimersByTimeAsync(5_000);
    const n = sent.filter((c) => c === 'list').length;
    expect(n).toBeGreaterThanOrEqual(2);
    mc.stopPolling();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sent.filter((c) => c === 'list')).toHaveLength(n);
  });
});

describe('McService failure logging', () => {
  const spy = () => ({ debug: vi.fn(), warn: vi.fn() });

  it('AUTH_FAILED warns exactly once across several polls', async () => {
    const logger = spy();
    const { mc } = setup({
      logger,
      rcon: () => {
        throw Object.assign(new Error('wrong password'), { code: 'AUTH_FAILED' });
      },
    });
    for (let i = 0; i < 4; i++) expect((await mc.refresh()).status).toBe('starting');
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('plain connection refused while starting never warns', async () => {
    const logger = spy();
    const { mc } = setup({ logger, rcon: refuse });
    for (let i = 0; i < 4; i++) await mc.refresh();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('warns once when stuck in starting for over 5 minutes, and re-arms after leaving it', async () => {
    vi.useFakeTimers();
    const logger = spy();
    const t = { rcon: refuse as Handler };
    const { mc } = setup({ logger, rcon: (c) => t.rcon(c) });
    await mc.refresh();
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    await mc.refresh();
    expect(logger.warn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    await mc.refresh();
    await mc.refresh();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    t.rcon = () => 'There are 0 of a max of 20 players online: ';
    expect((await mc.refresh()).status).toBe('running');
    t.rcon = refuse;
    for (let i = 0; i < 3; i++) await mc.refresh(); // lag tolerance, then `starting`
    expect(mc.state().status).toBe('starting');
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    await mc.refresh();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});

describe('McService hung docker', () => {
  it('times out a hung lookup, keeps the last state and frees the next refresh', async () => {
    vi.useFakeTimers();
    const logger = { debug: vi.fn(), warn: vi.fn() };
    const { mc, containers } = setup({ logger });
    expect((await mc.refresh()).status).toBe('running');
    containers.findByKind.mockImplementationOnce(() => new Promise(() => undefined));
    const hung = mc.refresh();
    await vi.advanceTimersByTimeAsync(30_001);
    expect((await hung).status).toBe('running');
    expect(logger.warn).toHaveBeenCalledTimes(1);
    containers.findByKind.mockResolvedValueOnce(null);
    expect((await mc.refresh()).status).toBe('missing');
  });
});

describe('McService rconProblem hint', () => {
  it('auth on AUTH_FAILED while starting, null once RCON answers', async () => {
    const t = {
      rcon: (() => {
        throw Object.assign(new Error('wrong password'), { code: 'AUTH_FAILED' });
      }) as Handler,
    };
    const { mc } = setup({ rcon: (c) => t.rcon(c) });
    expect(await mc.refresh()).toMatchObject({ status: 'starting', rconProblem: 'auth' });
    t.rcon = () => 'There are 0 of a max of 20 players online: ';
    expect(await mc.refresh()).toMatchObject({ status: 'running', rconProblem: null });
  });

  it('plain refusal: no hint for 5 minutes, then slow', async () => {
    vi.useFakeTimers();
    const { mc } = setup({ rcon: refuse });
    expect((await mc.refresh()).rconProblem).toBeNull();
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect((await mc.refresh()).rconProblem).toBeNull();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(await mc.refresh()).toMatchObject({ status: 'starting', rconProblem: 'slow' });
  });

  it('a stopped server has no hint', async () => {
    const { mc } = setup({ container: container({ state: 'exited', exitCode: 0 }) });
    expect((await mc.refresh()).rconProblem).toBeNull();
  });
});

describe('McService without Docker', () => {
  it('starts as unknown, never missing, until a lookup succeeds', async () => {
    const { mc, containers } = setup({ container: null });
    expect(mc.state().status).toBe('unknown');
    containers.findByKind.mockRejectedValueOnce(new Error('hiccup'));
    expect((await mc.refresh()).status).toBe('unknown');
    containers.findByKind.mockRejectedValueOnce(new DockerUnavailableError());
    expect((await mc.refresh()).status).toBe('unknown');
    expect((await mc.refresh()).status).toBe('missing');
  });

  it('a running server turns unknown when Docker becomes unreachable, and back', async () => {
    const { mc, containers } = setup();
    expect((await mc.refresh()).status).toBe('running');
    containers.findByKind.mockRejectedValueOnce(new DockerUnavailableError());
    expect(await mc.refresh()).toMatchObject({ status: 'unknown', containerId: null });
    expect((await mc.refresh()).status).toBe('running');
  });

  it('commands and actions fail with DockerUnavailableError -> 503', async () => {
    const s = setup();
    s.containers.findByKind.mockRejectedValue(new DockerUnavailableError());
    await expect(s.mc.op('Alex')).rejects.toBeInstanceOf(DockerUnavailableError);
    await expect(s.mc.start()).rejects.toBeInstanceOf(DockerUnavailableError);
    const { app, headers } = await buildLoggedInApp({ minecraft: s.mc });
    for (const url of ['/api/minecraft/start', '/api/minecraft/players/Alex/op']) {
      const res = await app.inject({ method: 'POST', url, headers, payload: {} });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({
        error: 'docker_unavailable',
        message:
          'Cannot reach Docker (socket-proxy). Check: docker compose -f deploy/compose.yml ps',
      });
    }
    const get = await app.inject({ method: 'GET', url: '/api/minecraft', headers });
    expect(get.json().status).toBe('unknown');
    await app.close();
  });
});

describe('McService under lag', () => {
  const answering: Handler = (cmd) => {
    if (cmd === 'list') return 'There are 1 of a max of 20 players online: Alex';
    if (cmd === 'data get entity Alex Pos')
      return 'Alex has the following entity data: [1d, 2d, 3d]';
    if (cmd === 'data get entity Alex Dimension')
      return 'Alex has the following entity data: "minecraft:overworld"';
    if (cmd === 'neoforge tps') return 'Overall: Mean tick time: 10.0 ms. Mean TPS: 20.0';
    return '';
  };

  it('keeps running with the last data until 3 consecutive probes fail', async () => {
    const t = { rcon: answering };
    const { mc } = setup({ rcon: (c) => t.rcon(c) });
    const good = await mc.refresh();
    expect(good.status).toBe('running');
    t.rcon = () => {
      throw new Error('Timeout for packet id 7');
    };
    for (let i = 0; i < 2; i++) {
      const s = await mc.refresh();
      expect(s.status).toBe('running');
      expect(s.players).toEqual(good.players);
      expect(s.tps).toBe(20);
    }
    expect((await mc.refresh()).status).toBe('starting');
    t.rcon = answering;
    expect((await mc.refresh()).status).toBe('running');
    t.rcon = refuse;
    expect((await mc.refresh()).status).toBe('running'); // the counter was reset
  });

  it('a new container run gets no lag tolerance', async () => {
    const t = { rcon: answering };
    const { mc, state } = setup({ rcon: (c) => t.rcon(c) });
    expect((await mc.refresh()).status).toBe('running');
    state.container = container({ startedAt: '2026-12-09T12:00:00Z' });
    t.rcon = refuse;
    expect((await mc.refresh()).status).toBe('starting');
  });

  it('skips per-player queries past the deadline, keeping the last known values', async () => {
    vi.useFakeTimers();
    const t = { slowTps: false };
    const { mc, sent } = setup({
      rcon: async (cmd) => {
        if (cmd === 'neoforge tps' && t.slowTps) {
          await new Promise((r) => setTimeout(r, 16_000));
        }
        return answering(cmd);
      },
    });
    const first = await mc.refresh();
    expect(first.players[0]?.pos).toEqual({ x: 1, y: 2, z: 3 });
    t.slowTps = true;
    sent.length = 0;
    const p = mc.refresh();
    await vi.advanceTimersByTimeAsync(16_001);
    const s = await p;
    expect(sent).toEqual(['list', 'neoforge tps']);
    expect(s.players[0]).toEqual(first.players[0]);
  });

  it('an abandoned poll (hard timeout) issues no further RCON commands', async () => {
    vi.useFakeTimers();
    const t = { hang: false };
    const { mc, sent } = setup({
      rcon: async (cmd) => {
        if (cmd === 'list' && t.hang) await new Promise((r) => setTimeout(r, 40_000));
        return answering(cmd);
      },
    });
    expect((await mc.refresh()).status).toBe('running');
    t.hang = true;
    sent.length = 0;
    const p = mc.refresh();
    await vi.advanceTimersByTimeAsync(30_001);
    expect((await p).status).toBe('running'); // timed out: last state kept
    await vi.advanceTimersByTimeAsync(10_000); // the hung `list` finally answers
    expect(sent).toEqual(['list']);
  });
});

describe('McService actions', () => {
  it('a container removed between lookup and act -> McNotCreatedError', async () => {
    const { mc, containers } = setup();
    containers.act.mockRejectedValue(new ContainerNotFoundError());
    await expect(mc.restart()).rejects.toBeInstanceOf(McNotCreatedError);
    await expect(mc.start()).rejects.toBeInstanceOf(McNotCreatedError);
  });

  it('start() without a container -> McNotCreatedError', async () => {
    const { mc, containers } = setup({ container: null });
    await expect(mc.start()).rejects.toBeInstanceOf(McNotCreatedError);
    expect(containers.act).not.toHaveBeenCalled();
  });

  it('start() with busy port -> McPortBusyError and act is never called', async () => {
    const { mc, containers, portInUse } = setup({
      container: container({ state: 'exited', exitCode: 0 }),
      portInUse: true,
    });
    await expect(mc.start()).rejects.toBeInstanceOf(McPortBusyError);
    expect(portInUse).toHaveBeenCalledWith(25588);
    expect(containers.act).not.toHaveBeenCalled();
  });

  it('start() with a free port starts the container', async () => {
    const { mc, containers } = setup({ container: container({ state: 'exited', exitCode: 0 }) });
    await mc.start();
    expect(containers.act).toHaveBeenCalledWith(MC_ID, 'start');
  });

  it('op() sends the command and echoes the reply', async () => {
    const { mc, sent } = setup({
      rcon: (cmd) =>
        cmd === 'op Alex'
          ? 'Made Alex a server operator'
          : 'There are 0 of a max of 20 players online: ',
    });
    const echoes: string[][] = [];
    mc.on('echo', (l: string[]) => echoes.push(l));
    await expect(mc.op('Alex')).resolves.toBe('Made Alex a server operator');
    expect(sent).toContain('op Alex');
    expect(echoes).toEqual([['[Panel] op Alex', 'Made Alex a server operator']]);
  });

  it('command() strips formatting and normalises the slash', async () => {
    const { mc, sent } = setup({
      rcon: (c) =>
        c === 'time set day' ? '§aSet the time' : 'There are 0 of a max of 20 players online: ',
    });
    await expect(mc.command('/time set day')).resolves.toBe('Set the time');
    expect(sent).toContain('time set day');
  });

  it('invalid input is rejected before readiness is checked', async () => {
    const { mc } = setup({ rcon: refuse });
    await expect(mc.kick('Al ex')).rejects.toBeInstanceOf(InvalidInputError);
    await expect(
      mc.teleport({ who: 'Alex', to: { x: Number.NaN, y: 0, z: 0 } }),
    ).rejects.toBeInstanceOf(InvalidInputError);
  });

  it('a connection loss during an action becomes McNotReadyError', async () => {
    const { mc } = setup({
      rcon: (cmd) => {
        if (cmd === 'list') return 'There are 0 of a max of 20 players online: ';
        throw new Error('socket closed');
      },
    });
    await expect(mc.deop('Alex')).rejects.toBeInstanceOf(McNotReadyError);
  });

  it('stop() says goodbye then stops with a 120s timeout, even when say fails', async () => {
    const { mc, containers, sent } = setup({
      rcon: (cmd) => {
        if (cmd.startsWith('say')) throw new Error('rcon down');
        return 'There are 0 of a max of 20 players online: ';
      },
    });
    await mc.stop();
    expect(sent).toContain('say Сервер зупиняється');
    expect(containers.act).toHaveBeenCalledWith(MC_ID, 'stop', { timeoutSec: 120 });
  });

  it('restart() sends say first and restarts with a 120s timeout', async () => {
    const { mc, containers, sent } = setup();
    await mc.restart();
    expect(sent).toContain('say Сервер зупиняється');
    expect(containers.act).toHaveBeenCalledWith(MC_ID, 'restart', { timeoutSec: 120 });
  });

  it('stop()/restart() without a container -> McNotCreatedError', async () => {
    const { mc } = setup({ container: null });
    await expect(mc.stop()).rejects.toBeInstanceOf(McNotCreatedError);
    await expect(mc.restart()).rejects.toBeInstanceOf(McNotCreatedError);
  });
});

describe('minecraft routes', () => {
  it('requires a session', async () => {
    const { mc } = setup();
    const app = await buildTestApp({ minecraft: mc });
    const res = await app.inject({ method: 'GET', url: '/api/minecraft' });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('GET returns the McState', async () => {
    const { mc } = setup();
    const { app, cookie } = await buildLoggedInApp({ minecraft: mc });
    const res = await app.inject({ method: 'GET', url: '/api/minecraft', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'running', containerId: MC_ID });
    await app.close();
  });

  it('POST player actions with an invalid nick -> 400', async () => {
    const { mc } = setup();
    const { app, headers } = await buildLoggedInApp({ minecraft: mc });
    const res = await app.inject({
      method: 'POST',
      url: '/api/minecraft/players/Al%20ex/kick',
      headers,
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('nickname');
    await app.close();
  });

  it('teleport with to:null -> 400 bad_request, not 500', async () => {
    const { mc } = setup();
    const { app, headers } = await buildLoggedInApp({ minecraft: mc });
    const res = await app.inject({
      method: 'POST',
      url: '/api/minecraft/teleport',
      headers,
      payload: { who: 'Alex', to: null },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'bad_request', message: 'Invalid request' });
    await app.close();
  });

  it('command / op / kick / teleport happy paths', async () => {
    const { mc, sent } = setup();
    const { app, headers } = await buildLoggedInApp({ minecraft: mc });
    const post = (url: string, payload?: unknown) =>
      app.inject({ method: 'POST', url, headers, payload: payload as never });
    expect((await post('/api/minecraft/command', { command: '/seed' })).json()).toEqual({
      output: '',
    });
    expect((await post('/api/minecraft/players/Alex/op')).json()).toEqual({ output: '' });
    expect((await post('/api/minecraft/players/Alex/kick', { reason: 'afk' })).statusCode).toBe(
      200,
    );
    expect(
      (await post('/api/minecraft/teleport', { who: 'Alex', to: { x: 1, y: 2, z: 3 } })).statusCode,
    ).toBe(200);
    expect(sent).toEqual(
      expect.arrayContaining(['seed', 'op Alex', 'kick Alex afk', 'tp Alex 1 2 3']),
    );
    await app.close();
  });

  it('command with a bad body -> 400', async () => {
    const { mc } = setup();
    const { app, headers } = await buildLoggedInApp({ minecraft: mc });
    const res = await app.inject({
      method: 'POST',
      url: '/api/minecraft/command',
      headers,
      payload: { command: 5 },
    });
    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it('maps domain errors to their status codes and messages', async () => {
    const cases = [
      [
        setup({ container: null }),
        '/api/minecraft/start',
        404,
        'The Minecraft container has not been created. On the server: cd ~/server-dashboard/deploy/minecraft && docker compose up -d',
      ],
      [
        setup({ container: container({ state: 'exited', exitCode: 0 }), portInUse: true }),
        '/api/minecraft/start',
        409,
        'Port 25588 is already in use: ./run.sh is probably running. Stop it and try again',
      ],
      [
        setup({ rcon: refuse }),
        '/api/minecraft/players/Alex/op',
        409,
        'The server is still starting',
      ],
    ] as const;
    for (const [s, url, code, message] of cases) {
      const { app, headers } = await buildLoggedInApp({ minecraft: s.mc });
      const res = await app.inject({ method: 'POST', url, headers, payload: {} });
      expect(res.statusCode).toBe(code);
      expect(res.json().message).toBe(message);
      await app.close();
    }
  });

  it('a container removed mid-action answers 404, not 500', async () => {
    const s = setup();
    s.containers.act.mockRejectedValue(new ContainerNotFoundError());
    const { app, headers } = await buildLoggedInApp({ minecraft: s.mc });
    const res = await app.inject({ method: 'POST', url: '/api/minecraft/restart', headers });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('mc_not_created');
    await app.close();
  });

  it('start/stop/restart answer 204', async () => {
    const { mc } = setup({ container: container({ state: 'exited', exitCode: 0 }) });
    const { app, headers } = await buildLoggedInApp({ minecraft: mc });
    for (const a of ['start', 'stop', 'restart']) {
      const res = await app.inject({ method: 'POST', url: `/api/minecraft/${a}`, headers });
      expect(res.statusCode).toBe(204);
    }
    await app.close();
  });

  it('POST without an allowed origin is refused by the guard', async () => {
    const { mc } = setup();
    const { app, cookie } = await buildLoggedInApp({ minecraft: mc });
    const res = await app.inject({
      method: 'POST',
      url: '/api/minecraft/start',
      headers: { cookie, origin: 'http://evil.test' },
    });
    expect(res.statusCode).toBe(403);
    expect(TEST_ORIGIN).toBeTruthy();
    await app.close();
  });
});
