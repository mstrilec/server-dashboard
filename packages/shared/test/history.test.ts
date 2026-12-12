import { describe, expect, it } from 'vitest';
import {
  ActivityDaySchema,
  ChatMessageSchema,
  HistoryEventKindSchema,
  HistoryEventSchema,
  HistoryRangeSchema,
  PlayerDetailSchema,
  PlayerTotalSchema,
  RestartOutcomeSchema,
  RestartResultSchema,
  TpsPointSchema,
} from '../src/index.js';

describe('history schemas', () => {
  it('HistoryRangeSchema accepts week, month, all and rejects year', () => {
    expect(HistoryRangeSchema.parse('week')).toBe('week');
    expect(HistoryRangeSchema.parse('month')).toBe('month');
    expect(HistoryRangeSchema.parse('all')).toBe('all');
    expect(HistoryRangeSchema.safeParse('year').success).toBe(false);
  });

  it('PlayerTotalSchema parses an example', () => {
    expect(
      PlayerTotalSchema.parse({
        player: 'Steve_01',
        seconds: 3600,
        sessions: 2,
        lastSeen: 1765000000000,
      }),
    ).toEqual({ player: 'Steve_01', seconds: 3600, sessions: 2, lastSeen: 1765000000000 });
  });

  it('ActivityDaySchema parses an example and rejects a bad day format', () => {
    expect(ActivityDaySchema.parse({ day: '2026-12-10', seconds: 120 })).toEqual({
      day: '2026-12-10',
      seconds: 120,
    });
    expect(ActivityDaySchema.safeParse({ day: '10.12.2026', seconds: 120 }).success).toBe(false);
  });

  it('TpsPointSchema parses an example', () => {
    const point = {
      at: 1765000000000,
      tps: 19.9,
      mspt: 12.3,
      worstDim: 'minecraft:overworld',
      worstTps: 18.5,
    };
    expect(TpsPointSchema.parse(point)).toEqual(point);
  });

  it('HistoryEventKindSchema accepts every kind and rejects unknown ones', () => {
    for (const kind of [
      'join',
      'leave',
      'advancement',
      'lag',
      'server_start',
      'server_stop',
      'restart',
    ]) {
      expect(HistoryEventKindSchema.parse(kind)).toBe(kind);
    }
    expect(HistoryEventKindSchema.safeParse('death').success).toBe(false);
  });

  it('HistoryEventSchema parses an example with and without a player', () => {
    const withPlayer = { id: 1, at: 1765000000000, kind: 'join', player: 'Steve_01', text: null };
    const serverEvent = {
      id: 2,
      at: 1765000001000,
      kind: 'server_start',
      player: null,
      text: 'старт',
    };
    expect(HistoryEventSchema.parse(withPlayer)).toEqual(withPlayer);
    expect(HistoryEventSchema.parse(serverEvent)).toEqual(serverEvent);
  });

  it('ChatMessageSchema parses an example', () => {
    const msg = { id: 5, at: 1765000000000, player: 'Alex', text: 'привіт' };
    expect(ChatMessageSchema.parse(msg)).toEqual(msg);
  });

  it('PlayerDetailSchema parses an example with open and closed sessions', () => {
    const detail = {
      player: 'Steve_01',
      firstSeen: 1764000000000,
      lastSeen: 1765000000000,
      totalSeconds: 7200,
      sessions: [
        { start: 1764000000000, end: 1764003600000 },
        { start: 1765000000000, end: null },
      ],
      advancements: [{ at: 1764000100000, title: 'Вхід у Незер', type: 'advancement' as const }],
    };
    expect(PlayerDetailSchema.parse(detail)).toEqual(detail);
    expect(
      PlayerDetailSchema.safeParse({
        ...detail,
        advancements: [{ at: 1, title: 'x', type: 'quest' }],
      }).success,
    ).toBe(false);
  });

  it('RestartOutcomeSchema accepts every outcome and rejects unknown ones', () => {
    for (const outcome of [
      'ok',
      'skipped_stopped',
      'cancelled_save',
      'cancelled_manual',
      'failed_timeout',
    ]) {
      expect(RestartOutcomeSchema.parse(outcome)).toBe(outcome);
    }
    expect(RestartOutcomeSchema.safeParse('failed').success).toBe(false);
  });

  it('RestartResultSchema parses an example with and without duration', () => {
    const ok = { at: 1765000000000, outcome: 'ok', durationSec: 42 };
    const skipped = { at: 1765000000000, outcome: 'skipped_stopped', durationSec: null };
    expect(RestartResultSchema.parse(ok)).toEqual(ok);
    expect(RestartResultSchema.parse(skipped)).toEqual(skipped);
  });
});
