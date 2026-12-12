import { afterEach, describe, expect, it } from 'vitest';
import { HistoryStore } from '../../src/history/store.js';

const TZ = 'Europe/Kyiv';
const T0 = Date.UTC(2026, 11, 10, 10, 0, 0);
const MIN = 60_000;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

let running = true;
let store: HistoryStore;

function make(): HistoryStore {
  running = true;
  store = new HistoryStore(':memory:', TZ, () => running);
  return store;
}

afterEach(() => store?.close());

describe('HistoryStore', () => {
  it('dedups the same join and keeps one session', () => {
    make();
    const ev = { kind: 'join', at: T0, player: 'Alex' } as const;
    expect(store.insert(ev)).toBe(true);
    expect(store.insert(ev)).toBe(false);
    store.insert({ kind: 'leave', at: T0 + HOUR, player: 'Alex' });
    expect(store.playerTotals('all', T0 + 2 * HOUR)[0]).toMatchObject({
      player: 'Alex',
      sessions: 1,
      seconds: 3600,
    });
  });

  it('dedups events with null player/text (server_start, lag)', () => {
    make();
    expect(store.insert({ kind: 'server_start', at: T0 })).toBe(true);
    expect(store.insert({ kind: 'server_start', at: T0 })).toBe(false);
    expect(store.insert({ kind: 'lag', at: T0 + 1, behindMs: 9055, ticks: 181 })).toBe(true);
    expect(store.insert({ kind: 'lag', at: T0 + 1, behindMs: 9055, ticks: 181 })).toBe(false);
    expect(store.events(null, 10).map((e) => e.kind)).toEqual(['lag', 'server_start']);
    expect(store.events(null, 10)[0]!.text).toBe('9055');
  });

  it('join 10:00 + leave 11:30 = 5400 s', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'ded_control' });
    store.insert({ kind: 'leave', at: T0 + 90 * MIN, player: 'ded_control' });
    const t = store.playerTotals('all', T0 + DAY);
    expect(t).toEqual([
      { player: 'ded_control', seconds: 5400, sessions: 1, lastSeen: T0 + 90 * MIN },
    ]);
  });

  it('server_stop closes open sessions at its time', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'server_stop', at: T0 + 2 * HOUR });
    running = false;
    expect(store.playerTotals('all', T0 + DAY)[0]!.seconds).toBe(7200);
    expect(store.player('Alex', T0 + DAY)!.sessions[0]).toEqual({
      start: T0,
      end: T0 + 2 * HOUR,
    });
  });

  it('a second join closes the previous open session', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'join', at: T0 + HOUR, player: 'Alex' });
    store.insert({ kind: 'leave', at: T0 + 2 * HOUR, player: 'Alex' });
    const t = store.playerTotals('all', T0 + DAY)[0]!;
    expect(t.sessions).toBe(2);
    expect(t.seconds).toBe(7200);
  });

  it('open session: runs to now while server is up, to last event when it is not', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'chat', at: T0 + 30 * MIN, player: 'Alex', text: 'hi' });
    expect(store.playerTotals('all', T0 + 2 * HOUR)[0]!.seconds).toBe(7200);
    running = false;
    expect(store.playerTotals('all', T0 + 2 * HOUR)[0]!.seconds).toBe(1800);
    expect(store.playerTotals('all', T0 + 10 * MIN)[0]!.seconds).toBe(600);
  });

  it('clips sessions to the week range and omits players outside it', () => {
    make();
    const now = T0 + 20 * DAY;
    store.insert({ kind: 'join', at: now - 7 * DAY - HOUR, player: 'Alex' });
    store.insert({ kind: 'leave', at: now - 7 * DAY + HOUR, player: 'Alex' });
    store.insert({ kind: 'join', at: now - 15 * DAY, player: 'Steve_01' });
    store.insert({ kind: 'leave', at: now - 15 * DAY + HOUR, player: 'Steve_01' });
    const week = store.playerTotals('week', now);
    expect(week).toHaveLength(1);
    expect(week[0]).toMatchObject({ player: 'Alex', seconds: 3600 });
    expect(store.playerTotals('month', now).map((t) => t.player)).toEqual(['Alex', 'Steve_01']);
  });

  it('splits a 23:30-00:30 Kyiv session into two days of 1800 s', () => {
    make();
    const start = Date.UTC(2026, 11, 10, 21, 30); // 23:30 Kyiv (UTC+2)
    store.insert({ kind: 'join', at: start, player: 'Alex' });
    store.insert({ kind: 'leave', at: start + HOUR, player: 'Alex' });
    const days = store.activity(start + 2 * HOUR);
    expect(days).toEqual([
      { day: '2026-12-10', seconds: 1800 },
      { day: '2026-12-11', seconds: 1800 },
    ]);
  });

  it('activity fills idle days with 0 up to today', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'leave', at: T0 + HOUR, player: 'Alex' });
    const days = store.activity(T0 + 2 * DAY);
    expect(days.map((d) => d.day)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12']);
    expect(days.map((d) => d.seconds)).toEqual([3600, 0, 0]);
    expect(store.activity(T0)).toHaveLength(1);
  });

  it('chat search is case-insensitive for Cyrillic and escapes %', () => {
    make();
    store.insert({ kind: 'chat', at: T0, player: 'Alex', text: 'дід, де ферма?' });
    store.insert({ kind: 'chat', at: T0 + 1, player: 'Steve_01', text: 'знижка 50% тут' });
    store.insert({ kind: 'chat', at: T0 + 2, player: 'Alex', text: 'a_b' });
    expect(store.chat({ text: 'ДІД', limit: 10 }).map((m) => m.text)).toEqual(['дід, де ферма?']);
    expect(store.chat({ text: '50%', limit: 10 }).map((m) => m.text)).toEqual(['знижка 50% тут']);
    expect(store.chat({ text: '%', limit: 10 })).toHaveLength(1);
    expect(store.chat({ text: 'a_b', limit: 10 })).toHaveLength(1);
    expect(store.chat({ text: 'a_', limit: 10 })).toHaveLength(1);
    expect(store.chat({ player: 'Steve_01', limit: 10 })).toHaveLength(1);
  });

  it('chat filters by Kyiv day and paginates newest first', () => {
    make();
    const late = Date.UTC(2026, 11, 10, 22, 30); // 00:30 on the 11th in Kyiv
    store.insert({ kind: 'chat', at: late, player: 'Alex', text: 'next day' });
    store.insert({ kind: 'chat', at: late - 2 * HOUR, player: 'Alex', text: 'same day' });
    expect(store.chat({ day: '2026-12-11', limit: 10 }).map((m) => m.text)).toEqual(['next day']);
    expect(store.chat({ day: '2026-12-10', limit: 10 }).map((m) => m.text)).toEqual(['same day']);
    expect(store.chat({ beforeMs: late, limit: 10 }).map((m) => m.text)).toEqual(['same day']);
    expect(store.chat({ limit: 10 }).map((m) => m.text)).toEqual(['next day', 'same day']);
  });

  it('events(null, 2) returns the 2 newest without chat; supports kind/since/before', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'chat', at: T0 + 1, player: 'Alex', text: 'hi' });
    store.insert({
      kind: 'advancement',
      at: T0 + 2,
      player: 'Alex',
      title: 'Stone Age',
      type: 'goal',
    });
    store.insert({ kind: 'leave', at: T0 + 3, player: 'Alex' });
    store.insert({ kind: 'lag', at: T0 + 4, behindMs: 100, ticks: 2 });
    expect(store.events(null, 2).map((e) => e.kind)).toEqual(['lag', 'leave']);
    expect(store.events(T0 + 3, 10).map((e) => e.kind)).toEqual(['advancement', 'join']);
    expect(store.events(null, 10, { kind: 'lag', sinceMs: T0 + 4 })).toHaveLength(1);
    expect(store.events(null, 10, { kind: 'lag', sinceMs: T0 + 5 })).toHaveLength(0);
    const adv = store.events(null, 10, { kind: 'advancement' })[0]!;
    expect(adv).toMatchObject({ player: 'Alex', text: 'Stone Age' });
  });

  it('records restarts as events with outcome and duration', () => {
    make();
    store.recordRestart({ at: T0, outcome: 'ok', durationSec: 180 });
    store.recordRestart({ at: T0 + 1, outcome: 'skipped_stopped', durationSec: null });
    const [b, a] = store.events(null, 10);
    expect(a).toMatchObject({ kind: 'restart', player: null, text: 'ok 180' });
    expect(b).toMatchObject({ kind: 'restart', player: null, text: 'skipped_stopped' });
  });

  it('player() detail: null for unknown, sessions newest first, advancements oldest first', () => {
    make();
    expect(store.player('Alex', T0)).toBeNull();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({
      kind: 'advancement',
      at: T0 + 2 * MIN,
      player: 'Alex',
      title: 'B',
      type: 'goal',
    });
    store.insert({
      kind: 'advancement',
      at: T0 + MIN,
      player: 'Alex',
      title: 'A',
      type: 'advancement',
    });
    store.insert({ kind: 'leave', at: T0 + HOUR, player: 'Alex' });
    store.insert({ kind: 'join', at: T0 + 2 * HOUR, player: 'Alex' });
    const d = store.player('Alex', T0 + 3 * HOUR)!;
    expect(d.firstSeen).toBe(T0);
    expect(d.totalSeconds).toBe(7200);
    expect(d.lastSeen).toBe(T0 + 3 * HOUR);
    expect(d.sessions).toEqual([
      { start: T0 + 2 * HOUR, end: null },
      { start: T0, end: T0 + HOUR },
    ]);
    expect(d.advancements.map((a) => [a.title, a.type])).toEqual([
      ['A', 'advancement'],
      ['B', 'goal'],
    ]);
  });

  it('player() open session: end null while running, last event (≤ now) once stopped', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'chat', at: T0 + 30 * MIN, player: 'Alex', text: 'hi' });
    expect(store.player('Alex', T0 + 2 * HOUR)!.sessions[0]).toEqual({ start: T0, end: null });

    running = false;
    const d = store.player('Alex', T0 + 2 * HOUR)!;
    expect(d.sessions[0]).toEqual({ start: T0, end: T0 + 30 * MIN });
    expect(d.totalSeconds).toBe(1800);
    expect(store.player('Alex', T0 + 10 * MIN)!.sessions[0]).toEqual({
      start: T0,
      end: T0 + 10 * MIN,
    });
  });

  it('player() keeps only the last 50 sessions', () => {
    make();
    for (let i = 0; i < 60; i++) {
      store.insert({ kind: 'join', at: T0 + i * HOUR, player: 'Alex' });
      store.insert({ kind: 'leave', at: T0 + i * HOUR + MIN, player: 'Alex' });
    }
    expect(store.player('Alex', T0 + 100 * HOUR)!.sessions).toHaveLength(50);
  });

  it('getSchedule defaults and round-trips; ingest and backfill state persist', () => {
    make();
    expect(store.getSchedule()).toEqual({ enabled: true, time: '05:00' });
    store.setSchedule({ enabled: false, time: '04:30' });
    expect(store.getSchedule()).toEqual({ enabled: false, time: '04:30' });
    expect(store.getIngest()).toBeNull();
    store.setIngest({ inode: 7, offset: 1234 });
    expect(store.getIngest()).toEqual({ inode: 7, offset: 1234 });
    expect(store.isBackfilled()).toBe(false);
    store.markBackfilled();
    expect(store.isBackfilled()).toBe(true);
  });

  it('tps range query and pruneTps drops points older than 30 days', () => {
    make();
    const now = T0 + 40 * DAY;
    const pt = (at: number) => ({ at, tps: 20, mspt: 5, worstDim: 'overworld', worstTps: 19.5 });
    store.recordTps(pt(now - 31 * DAY));
    store.recordTps(pt(now - 29 * DAY));
    store.recordTps(pt(now));
    expect(store.tps(0)).toHaveLength(3);
    store.pruneTps(now - 30 * DAY);
    expect(store.tps(0).map((p) => p.at)).toEqual([now - 29 * DAY, now]);
    expect(store.tps(now)).toHaveLength(1);
  });

  it('a server start after a crash ends open sessions at the last event, not at the start', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'join', at: T0 + 10 * MIN, player: 'Steve_01' });
    store.insert({ kind: 'chat', at: T0 + 30 * MIN, player: 'Alex', text: 'hi' });
    // crash: no `Stopping server`; the server comes back five hours later
    store.insert({ kind: 'server_start', at: T0 + 5 * HOUR });
    const totals = store.playerTotals('all', T0 + 6 * HOUR);
    expect(totals.find((t) => t.player === 'Alex')!.seconds).toBe(1800);
    expect(totals.find((t) => t.player === 'Steve_01')!.seconds).toBe(1200);
    expect(store.player('Alex', T0 + 6 * HOUR)!.sessions[0]).toEqual({
      start: T0,
      end: T0 + 30 * MIN,
    });
    expect(store.activity(T0 + 6 * HOUR).at(-1)!.seconds).toBe(3000);
  });

  it('a crash end is raised to the newest TPS sample before the start, capped at the start', () => {
    make();
    const pt = (at: number) => ({ at, tps: 20, mspt: 5, worstDim: 'Overworld', worstTps: 20 });
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.recordTps(pt(T0 + 50 * MIN));
    store.recordTps(pt(T0 + 6 * HOUR)); // after the new start: not evidence of the old run
    store.insert({ kind: 'server_start', at: T0 + 5 * HOUR });
    expect(store.player('Alex', T0 + 7 * HOUR)!.sessions[0]).toEqual({
      start: T0,
      end: T0 + 50 * MIN,
    });
  });

  it('a clean stop then start keeps sessions ending at the stop', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'server_stop', at: T0 + HOUR });
    store.insert({ kind: 'server_start', at: T0 + 2 * HOUR });
    expect(store.player('Alex', T0 + 3 * HOUR)!.sessions[0]).toEqual({
      start: T0,
      end: T0 + HOUR,
    });
  });

  it('closing events never end a session that starts after them (out-of-order input)', () => {
    make();
    store.insert({ kind: 'join', at: T0 + 2 * HOUR, player: 'Alex' });
    store.insert({ kind: 'leave', at: T0 + HOUR, player: 'Alex' });
    store.insert({ kind: 'server_stop', at: T0 + HOUR });
    expect(store.player('Alex', T0 + 3 * HOUR)!.sessions[0]).toEqual({
      start: T0 + 2 * HOUR,
      end: null,
    });
  });

  it('pages through events that share the boundary millisecond with an (at, id) cursor', () => {
    make();
    store.insert({ kind: 'join', at: T0, player: 'Alex' });
    store.insert({ kind: 'join', at: T0 + 1, player: 'Steve_01' });
    store.insert({ kind: 'join', at: T0 + 1, player: 'ded_control' });
    store.insert({ kind: 'join', at: T0 + 1, player: 'Steve_02' });
    store.insert({ kind: 'leave', at: T0 + 2, player: 'Alex' });
    const seen: string[] = [];
    let page = store.events(null, 2);
    while (page.length > 0) {
      seen.push(...page.map((e) => `${e.kind}:${e.player}`));
      const last = page[page.length - 1]!;
      page = store.events(last.at, 2, { beforeId: last.id });
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    // without an id the old `at < before` behaviour stays
    expect(store.events(T0 + 1, 10).map((e) => e.player)).toEqual(['Alex']);
  });

  it('pages through chat messages that share the boundary millisecond', () => {
    make();
    for (const [i, who] of ['Alex', 'Steve_01', 'ded_control', 'Steve_02'].entries()) {
      store.insert({ kind: 'chat', at: T0, player: who, text: `m${i}` });
    }
    const first = store.chat({ limit: 3 });
    const last = first[first.length - 1]!;
    const rest = store.chat({ limit: 3, beforeMs: last.at, beforeId: last.id });
    expect([...first, ...rest].map((m) => m.text).sort()).toEqual(['m0', 'm1', 'm2', 'm3']);
    expect(store.chat({ limit: 3, beforeMs: T0 })).toHaveLength(0);
  });

  it('lastRestart() reads the newest restart event back', () => {
    make();
    expect(store.lastRestart()).toBeNull();
    store.recordRestart({ at: T0, outcome: 'cancelled_save', durationSec: null });
    store.recordRestart({ at: T0 + DAY, outcome: 'ok', durationSec: 95 });
    expect(store.lastRestart()).toEqual({ at: T0 + DAY, outcome: 'ok', durationSec: 95 });
    store.recordRestart({ at: T0 + 2 * DAY, outcome: 'skipped_stopped', durationSec: null });
    expect(store.lastRestart()).toEqual({
      at: T0 + 2 * DAY,
      outcome: 'skipped_stopped',
      durationSec: null,
    });
  });
});
