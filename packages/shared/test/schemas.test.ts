import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  ChannelSchema,
  ClientMessageSchema,
  CommandRequestSchema,
  CommandResultSchema,
  ContainerActionSchema,
  ContainerStateSchema,
  ContainerSummarySchema,
  KickRequestSchema,
  McStateSchema,
  McStatusSchema,
  MetricsPointSchema,
  MetricsSnapshotSchema,
  PlayerSchema,
  ServerMessageSchema,
  TeleportRequestSchema,
  TopologyNodeSchema,
  TopologySchema,
} from '../src/index.js';

const snapshot = {
  at: 1,
  cpu: { percent: 12.5, model: 'Ryzen', cores: 8 },
  memory: { usedBytes: 1, totalBytes: 2 },
  disk: { usedBytes: 1, totalBytes: 2, availBytes: 1 },
  temperatureC: 45,
  network: { rxBytesPerSec: 1, txBytesPerSec: 2 },
  uptimeSec: 100,
  os: 'Ubuntu',
};
const container = {
  id: 'abc',
  name: 'web',
  project: 'p',
  service: 's',
  state: 'running',
  status: 'Up 1 hour',
  startedAt: '2026-01-01T00:00:00Z',
  exitCode: null,
  memoryBytes: 10,
  protected: false,
  kind: null,
};
const mc = {
  status: 'running',
  containerId: 'abc',
  startedAt: null,
  players: [{ name: 'Steve', op: true, dimension: 'overworld', pos: { x: 1, y: 2, z: 3 } }],
  online: 1,
  max: 20,
  tps: 20,
  memoryBytes: 1,
  memoryLimitBytes: 2,
  rconProblem: null,
};
const node = {
  id: 'n',
  label: 'N',
  side: 'left',
  kind: 'project',
  status: 'ok',
  running: 1,
  total: 1,
  description: null,
  containerIds: ['abc'],
};

describe('schemas', () => {
  it('parses metrics', () => {
    expect(MetricsSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(
      MetricsSnapshotSchema.parse({ ...snapshot, disk: null, temperatureC: null }).disk,
    ).toBeNull();
    expect(
      MetricsPointSchema.parse({ at: 1, cpu: 1, memUsedBytes: 2, tempC: null, rxBps: 3, txBps: 4 }),
    ).toBeTruthy();
  });

  it('parses containers', () => {
    expect(ContainerSummarySchema.parse(container)).toEqual(container);
    expect(ContainerSummarySchema.safeParse({ ...container, state: 'bogus' }).success).toBe(false);
    expect(ContainerStateSchema.parse('dead')).toBe('dead');
    expect(ContainerActionSchema.parse('restart')).toBe('restart');
    expect(ContainerActionSchema.safeParse('kill').success).toBe(false);
  });

  it('parses minecraft', () => {
    expect(McStateSchema.parse(mc)).toEqual(mc);
    expect(McStatusSchema.parse('crashed')).toBe('crashed');
    expect(McStatusSchema.parse('unknown')).toBe('unknown');
    expect(McStateSchema.parse({ ...mc, rconProblem: 'auth' }).rconProblem).toBe('auth');
    expect(PlayerSchema.parse({ name: 'a', op: false, dimension: null, pos: null }).pos).toBeNull();
    expect(CommandRequestSchema.parse({ command: 'list' })).toEqual({ command: 'list' });
    expect(CommandResultSchema.parse({ output: 'ok' })).toEqual({ output: 'ok' });
    expect(KickRequestSchema.parse({})).toEqual({});
    expect(KickRequestSchema.parse({ reason: 'afk' })).toEqual({ reason: 'afk' });
  });

  it('TeleportRequest accepts both forms of to', () => {
    expect(TeleportRequestSchema.safeParse({ who: 'a', to: { player: 'b' } }).success).toBe(true);
    expect(TeleportRequestSchema.safeParse({ who: 'a', to: { x: 1, y: 2, z: 3 } }).success).toBe(
      true,
    );
    expect(TeleportRequestSchema.safeParse({ who: 'a', to: { x: 1 } }).success).toBe(false);
  });

  it('parses topology', () => {
    expect(TopologyNodeSchema.parse(node)).toEqual(node);
    const topo = { host: { label: 'h', os: 'o', uptimeSec: 1 }, nodes: [node] };
    expect(TopologySchema.parse(topo)).toEqual(topo);
  });

  it('Channel and ClientMessage', () => {
    expect(ChannelSchema.parse('logs:abc123')).toBe('logs:abc123');
    expect(ChannelSchema.parse('metrics')).toBe('metrics');
    expect(ChannelSchema.safeParse('logs:').success).toBe(false);
    expect(ClientMessageSchema.safeParse({ type: 'subscribe', channel: 'foo' }).success).toBe(
      false,
    );
    expect(ClientMessageSchema.safeParse({ type: 'unsubscribe', channel: 'logs:x' }).success).toBe(
      true,
    );
  });

  it('ServerMessage variants', () => {
    const msgs = [
      { type: 'metrics', data: snapshot },
      { type: 'containers', data: [container] },
      { type: 'minecraft', data: mc },
      { type: 'log', containerId: 'abc', lines: ['a'] },
      { type: 'error', message: 'x' },
    ];
    for (const m of msgs) expect(ServerMessageSchema.safeParse(m).success).toBe(true);
    expect(ServerMessageSchema.safeParse({ type: 'log', lines: [] }).success).toBe(false);
  });

  it('ApiError', () => {
    expect(ApiErrorSchema.parse({ error: 'x', message: 'Помилка' })).toBeTruthy();
  });
});
