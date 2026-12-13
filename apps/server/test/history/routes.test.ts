import { afterEach, describe, expect, it } from 'vitest';
import {
  ActivityDaySchema,
  ChatMessageSchema,
  HistoryEventSchema,
  PlayerDetailSchema,
  PlayerTotalSchema,
  TpsPointSchema,
} from '@sd/shared';
import type { FastifyInstance } from 'fastify';
import { HistoryStore } from '../../src/history/store.js';
import { buildLoggedInApp, buildTestApp } from '../helpers.js';

const T0 = Date.now() - 3 * 3600_000;
const MIN = 60_000;

let store: HistoryStore;
let app: FastifyInstance;
let cookie: string;

async function setup(): Promise<void> {
  store = new HistoryStore(':memory:', 'Europe/Kyiv', () => true);
  store.insert({ kind: 'server_start', at: T0 - MIN });
  store.insert({ kind: 'join', at: T0, player: 'ded_control' });
  store.insert({ kind: 'join', at: T0 + MIN, player: 'Steve_01' });
  store.insert({ kind: 'chat', at: T0 + 2 * MIN, player: 'ded_control', text: 'Привіт усім' });
  store.insert({ kind: 'chat', at: T0 + 3 * MIN, player: 'Steve_01', text: 'hello there' });
  store.insert({
    kind: 'advancement',
    at: T0 + 4 * MIN,
    player: 'Alex',
    title: 'Stone Age',
    type: 'advancement',
  });
  store.insert({ kind: 'lag', at: T0 + 5 * MIN, behindMs: 9055, ticks: 181 });
  store.insert({ kind: 'leave', at: T0 + 60 * MIN, player: 'ded_control' });
  store.recordTps({
    at: T0 + 10 * MIN,
    tps: 19.9,
    mspt: 12,
    worstDim: 'overworld',
    worstTps: 19.8,
  });
  store.recordTps({
    at: T0 - 30 * 3600_000,
    tps: 20,
    mspt: 5,
    worstDim: 'overworld',
    worstTps: 20,
  });
  ({ app, cookie } = await buildLoggedInApp({ history: store }));
}

afterEach(async () => {
  await app?.close();
  store?.close();
});

const get = (url: string) => app.inject({ method: 'GET', url, headers: { cookie } });

describe('history routes: auth', () => {
  it.each([
    '/api/history/players',
    '/api/history/activity',
    '/api/history/tps',
    '/api/history/events',
    '/api/history/chat',
    '/api/history/players/Alex',
  ])('401 without a session: %s', async (url) => {
    store = new HistoryStore(':memory:', 'Europe/Kyiv', () => true);
    app = await buildTestApp({ history: store });
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
  });
});

describe('history routes', () => {
  it('players: totals match the schema; unknown range is 400', async () => {
    await setup();
    const res = await get('/api/history/players?range=all');
    expect(res.statusCode).toBe(200);
    const body = res.json<unknown[]>();
    expect(body.length).toBeGreaterThan(0);
    for (const row of body) PlayerTotalSchema.parse(row);
    const bad = await get('/api/history/players?range=year');
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'bad_request', message: 'Invalid request' });
  });

  it('activity: matches the schema', async () => {
    await setup();
    const res = await get('/api/history/activity');
    expect(res.statusCode).toBe(200);
    const body = res.json<unknown[]>();
    expect(body.length).toBeGreaterThan(0);
    for (const row of body) ActivityDaySchema.parse(row);
  });

  it('tps: default 24 h window, hours narrows/widens, bounds are 400', async () => {
    await setup();
    const day = await get('/api/history/tps');
    expect(day.statusCode).toBe(200);
    const pts = day.json<unknown[]>();
    expect(pts).toHaveLength(1);
    TpsPointSchema.parse(pts[0]);
    expect(await get('/api/history/tps?hours=48').then((r) => r.json<unknown[]>())).toHaveLength(2);
    expect((await get('/api/history/tps?hours=0')).statusCode).toBe(400);
    expect((await get('/api/history/tps?hours=721')).statusCode).toBe(400);
    expect((await get('/api/history/tps?hours=abc')).statusCode).toBe(400);
  });

  it('events: matches the schema, newest first, before paginates', async () => {
    await setup();
    const res = await get('/api/history/events?limit=3');
    expect(res.statusCode).toBe(200);
    const page = res.json<{ id: number; at: number }[]>();
    expect(page).toHaveLength(3);
    for (const row of page) HistoryEventSchema.parse(row);
    const older = await get(`/api/history/events?limit=50&before=${page[2]!.at}`);
    expect(older.json<{ at: number }[]>().every((e) => e.at < page[2]!.at)).toBe(true);
  });

  it('events and chat: a (before, beforeId) cursor keeps rows that share the boundary ms', async () => {
    await setup();
    const at = T0 + 90 * MIN;
    for (const player of ['Alex', 'Steve_01', 'ded_control']) {
      store.insert({ kind: 'join', at, player });
      store.insert({ kind: 'chat', at, player, text: `hi from ${player}` });
    }
    for (const feed of ['events', 'chat']) {
      const first = (await get(`/api/history/${feed}?limit=2`)).json<
        { id: number; at: number }[]
      >();
      expect(first.map((r) => r.at)).toEqual([at, at]);
      const last = first[1]!;
      const res = await get(`/api/history/${feed}?limit=2&before=${last.at}&beforeId=${last.id}`);
      expect(res.statusCode).toBe(200);
      const next = res.json<{ id: number; at: number }[]>();
      expect(next[0]).toMatchObject({ at });
      expect(next[0]!.id).toBeLessThan(last.id);
    }
  });

  it('events and chat: beforeId needs before and must be a positive integer', async () => {
    await setup();
    for (const feed of ['events', 'chat']) {
      expect((await get(`/api/history/${feed}?beforeId=5`)).statusCode).toBe(400);
      expect((await get(`/api/history/${feed}?before=5&beforeId=0`)).statusCode).toBe(400);
      expect((await get(`/api/history/${feed}?before=5&beforeId=x`)).statusCode).toBe(400);
      expect((await get(`/api/history/${feed}?before=5&beforeId=`)).statusCode).toBe(200);
    }
  });

  it('events: limit bounds and bad before are 400', async () => {
    await setup();
    expect((await get('/api/history/events?limit=500')).statusCode).toBe(400);
    expect((await get('/api/history/events?limit=0')).statusCode).toBe(400);
    expect((await get('/api/history/events?before=-1')).statusCode).toBe(400);
    expect((await get('/api/history/events?before=x')).statusCode).toBe(400);
  });

  it('events: kind filters, chat is not a kind, since filters', async () => {
    await setup();
    const lag = await get('/api/history/events?kind=lag');
    const rows = lag.json<{ kind: string }[]>();
    expect(rows).toHaveLength(1);
    expect(rows.every((e) => e.kind === 'lag')).toBe(true);
    expect((await get('/api/history/events?kind=chat')).statusCode).toBe(400);
    const since = await get(`/api/history/events?since=${T0 + 5 * MIN}`);
    expect(since.json<{ at: number }[]>().every((e) => e.at >= T0 + 5 * MIN)).toBe(true);
    expect(since.json<unknown[]>()).toHaveLength(2);
    expect((await get('/api/history/events?since=-5')).statusCode).toBe(400);
  });

  it('chat: matches the schema; q, player filters; empty params are absent', async () => {
    await setup();
    const all = await get('/api/history/chat?q=&player=');
    expect(all.statusCode).toBe(200);
    const rows = all.json<unknown[]>();
    expect(rows).toHaveLength(2);
    for (const row of rows) ChatMessageSchema.parse(row);
    expect(await get('/api/history/chat?q=ПРИВІТ').then((r) => r.json<unknown[]>())).toHaveLength(
      1,
    );
    const byPlayer = await get('/api/history/chat?player=Steve_01');
    expect(byPlayer.json<{ player: string }[]>().map((m) => m.player)).toEqual(['Steve_01']);
  });

  it('chat: day filter works and only real calendar dates pass', async () => {
    await setup();
    const day = new Date(T0 + 2 * MIN).toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });
    expect((await get(`/api/history/chat?day=${day}`)).statusCode).toBe(200);
    for (const bad of ['2026-13-01', '2026-02-30', '2026-1-1', 'today']) {
      expect((await get(`/api/history/chat?day=${bad}`)).statusCode).toBe(400);
    }
  });

  it('chat: bad player nick (v1 message), long q, limit 500 are 400', async () => {
    await setup();
    const nick = await get('/api/history/chat?player=Al%20ex');
    expect(nick.statusCode).toBe(400);
    expect(nick.json<{ message: string }>().message).toBe(
      'A nickname may contain only Latin letters, digits and _ (up to 16 characters)',
    );
    expect((await get(`/api/history/chat?q=${'a'.repeat(101)}`)).statusCode).toBe(400);
    expect((await get('/api/history/chat?limit=500')).statusCode).toBe(400);
  });

  it('player: detail matches the schema', async () => {
    await setup();
    const res = await get('/api/history/players/ded_control');
    expect(res.statusCode).toBe(200);
    expect(PlayerDetailSchema.parse(res.json()).player).toBe('ded_control');
  });

  it('player: invalid nick is 400 with the v1 message, unknown nick is 404', async () => {
    await setup();
    const bad = await get('/api/history/players/Al%20ex');
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ message: string }>().message).toBe(
      'A nickname may contain only Latin letters, digits and _ (up to 16 characters)',
    );
    const none = await get('/api/history/players/Steve_09');
    expect(none.statusCode).toBe(404);
    expect(none.json()).toEqual({
      error: 'not_found',
      message: 'No such player in the history',
    });
  });
});
