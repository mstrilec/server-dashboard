import { EventEmitter } from 'node:events';
import type { WorldState } from '@sd/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type WebSocket from 'ws';
import {
  parsePredicate,
  parseTimeQuery,
  phaseOf,
  WorldService,
} from '../../src/minecraft/world.js';
import type { Rcon } from '../../src/minecraft/rcon.js';
import { buildLoggedInApp } from '../helpers.js';

const NULLS: WorldState = {
  available: false,
  daytime: null,
  day: null,
  phase: null,
  weather: null,
};

const ANSWERS: Record<string, string> = {
  'time query daytime': 'The time is 16853',
  'time query day': 'The time is 1462',
  'execute if predicate {condition:"minecraft:weather_check",raining:true}': 'Test passed',
  'execute if predicate {condition:"minecraft:weather_check",thundering:true}': 'Test failed',
};

function fakeRcon(answers: Record<string, string> = ANSWERS) {
  const send = vi.fn(async (cmd: string) => {
    const a = answers[cmd];
    if (a === undefined) throw new Error(`unexpected ${cmd}`);
    return a;
  });
  return { send, close: vi.fn(async () => undefined) } satisfies Rcon;
}

const logger = () => ({ warn: vi.fn() });

afterEach(() => {
  vi.useRealTimers();
});

describe('parsers', () => {
  it('parseTimeQuery reads plain, ANSI and section-sign answers', () => {
    expect(parseTimeQuery('The time is 16853')).toBe(16853);
    expect(parseTimeQuery('\u001b[0mThe time is 1462\u001b[m')).toBe(1462);
    expect(parseTimeQuery('§eThe time is §c0')).toBe(0);
    expect(parseTimeQuery('nonsense')).toBeNull();
  });

  it('parsePredicate reads Test passed / Test failed', () => {
    expect(parsePredicate('Test passed')).toBe(true);
    expect(parsePredicate('\u001b[32mTest failed\u001b[0m')).toBe(false);
    expect(parsePredicate('Unknown command')).toBeNull();
  });

  it('phaseOf maps daytime to the four phases', () => {
    expect(phaseOf(0)).toBe('day');
    expect(phaseOf(11999)).toBe('day');
    expect(phaseOf(12000)).toBe('sunset');
    expect(phaseOf(13799)).toBe('sunset');
    expect(phaseOf(13800)).toBe('night');
    expect(phaseOf(16853)).toBe('night');
    expect(phaseOf(22199)).toBe('night');
    expect(phaseOf(22200)).toBe('sunrise');
    expect(phaseOf(23999)).toBe('sunrise');
  });
});

describe('WorldService', () => {
  it('polls the four commands and reports the world', async () => {
    const rcon = fakeRcon();
    const w = new WorldService({ rcon, mcStatus: () => 'running', logger: logger() });
    const states: WorldState[] = [];
    w.on('state', (s: WorldState) => states.push(s));
    w.startPolling();
    await vi.waitFor(() => expect(w.state().available).toBe(true));
    w.stopPolling();
    expect(w.state()).toEqual({
      available: true,
      daytime: 16853,
      day: 1462,
      phase: 'night',
      weather: 'rain',
    });
    expect(states).toHaveLength(1);
    expect(rcon.send.mock.calls.map((c) => c[0])).toEqual(Object.keys(ANSWERS));
  });

  it('thunder wins over rain, no precipitation is clear', async () => {
    const thunder = fakeRcon({
      ...ANSWERS,
      'execute if predicate {condition:"minecraft:weather_check",thundering:true}': 'Test passed',
    });
    const a = new WorldService({ rcon: thunder, mcStatus: () => 'running' });
    a.startPolling();
    await vi.waitFor(() => expect(a.state().weather).toBe('thunder'));
    a.stopPolling();

    const clear = fakeRcon({
      ...ANSWERS,
      'execute if predicate {condition:"minecraft:weather_check",raining:true}': 'Test failed',
    });
    const b = new WorldService({ rcon: clear, mcStatus: () => 'running' });
    b.startPolling();
    await vi.waitFor(() => expect(b.state().weather).toBe('clear'));
    b.stopPolling();
  });

  it('does not touch RCON and does not warn while minecraft is not running', async () => {
    const rcon = fakeRcon();
    const log = logger();
    const w = new WorldService({ rcon, mcStatus: () => 'stopped', logger: log });
    const onState = vi.fn();
    w.on('state', onState);
    w.startPolling();
    await new Promise((r) => setTimeout(r, 20));
    w.stopPolling();
    expect(w.state()).toEqual(NULLS);
    expect(rcon.send).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
    expect(onState).not.toHaveBeenCalled();
  });

  it('warns once for repeated failures, again only after a recovery', async () => {
    vi.useFakeTimers();
    let fail = true;
    const rcon: Rcon = {
      send: vi.fn(async (cmd: string) => {
        if (fail) throw new Error('rcon down');
        return ANSWERS[cmd]!;
      }),
      close: async () => undefined,
    };
    const log = logger();
    const w = new WorldService({ rcon, mcStatus: () => 'running', pollMs: 1000, logger: log });
    w.startPolling();
    await vi.advanceTimersByTimeAsync(2000); // three cycles: immediate + two ticks
    expect(w.state()).toEqual(NULLS);
    expect(log.warn).toHaveBeenCalledTimes(1);

    fail = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.state().available).toBe(true);
    fail = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(log.warn).toHaveBeenCalledTimes(2);
    w.stopPolling();
  });

  it('emits state only on change', async () => {
    vi.useFakeTimers();
    const w = new WorldService({ rcon: fakeRcon(), mcStatus: () => 'running', pollMs: 1000 });
    const onState = vi.fn();
    w.on('state', onState);
    w.startPolling();
    await vi.advanceTimersByTimeAsync(3000);
    w.stopPolling();
    expect(onState).toHaveBeenCalledTimes(1);
  });
});

describe('ws world channel', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('sends the state on subscribe, starts polling, stops after the last unsubscribe', async () => {
    const STATE: WorldState = {
      available: true,
      daytime: 100,
      day: 3,
      phase: 'day',
      weather: 'clear',
    };
    const world = Object.assign(new EventEmitter(), {
      state: () => STATE,
      startPolling: vi.fn(),
      stopPolling: vi.fn(),
    });
    const logged = await buildLoggedInApp({
      metrics: {
        sampler: Object.assign(new EventEmitter(), { latest: () => null }) as never,
        history: {} as never,
      },
      containers: Object.assign(new EventEmitter(), { list: async () => [] }) as never,
      docker: {} as never,
      world: world as never,
    });
    app = logged.app;
    const ws: WebSocket = await app.injectWS('/api/ws', { headers: logged.headers });
    const msgs: unknown[] = [];
    ws.on('message', (d) => msgs.push(JSON.parse(String(d))));

    ws.send(JSON.stringify({ type: 'subscribe', channel: 'world' }));
    await vi.waitFor(() => expect(msgs).toEqual([{ type: 'world', data: STATE }]));
    expect(world.startPolling).toHaveBeenCalled();

    const changed = { ...STATE, weather: 'rain' };
    world.emit('state', changed);
    await vi.waitFor(() => expect(msgs[1]).toEqual({ type: 'world', data: changed }));

    ws.send(JSON.stringify({ type: 'unsubscribe', channel: 'world' }));
    await vi.waitFor(() => expect(world.stopPolling).toHaveBeenCalled());
  });
});
