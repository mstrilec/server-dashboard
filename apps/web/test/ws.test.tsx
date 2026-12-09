import type { MetricsSnapshot } from '@sd/shared';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SocketContext, useChannel, useConnection, useLogLines } from '../src/lib/ws';
import { fakeSocketClient } from './utils';

const metrics = { at: 1, cpu: { percent: 7 } } as unknown as MetricsSnapshot;

function wrapperFor(client: ReturnType<typeof fakeSocketClient>['client']) {
  return ({ children }: { children: ReactNode }) => (
    <SocketContext.Provider value={client}>{children}</SocketContext.Provider>
  );
}

describe('SocketClient', () => {
  it('connects lazily and subscribes once the socket opens', () => {
    const { client, sockets } = fakeSocketClient();
    expect(sockets).toHaveLength(0);
    client.subscribe('metrics', () => {});
    client.subscribe('metrics', () => {});
    expect(sockets).toHaveLength(1);
    sockets[0]!.open();
    expect(sockets[0]!.sent).toEqual([{ type: 'subscribe', channel: 'metrics' }]);
    client.close();
  });

  it('backs off 1 → 2 → 4 s (max 30 s), re-subscribes after reconnect and checks the session', () => {
    vi.useFakeTimers();
    const onConnectFailed = vi.fn();
    const { client, sockets } = fakeSocketClient(onConnectFailed);
    client.subscribe('metrics', () => {});
    client.subscribe('logs:abc', () => {});
    sockets[0]!.open();
    sockets[0]!.drop();
    expect(client.getState()).toBe('reconnecting');
    expect(onConnectFailed).not.toHaveBeenCalled();

    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
    sockets[1]!.drop(); // upgrade refused: never opened
    expect(onConnectFailed).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
    sockets[2]!.drop();
    vi.advanceTimersByTime(4000);
    expect(sockets).toHaveLength(4);
    for (let i = 4; i < 10; i++) {
      sockets[i - 1]!.drop();
      vi.advanceTimersByTime(30_000);
    }
    expect(sockets).toHaveLength(10);
    sockets[9]!.drop();
    vi.advanceTimersByTime(29_999);
    expect(sockets).toHaveLength(10);

    vi.advanceTimersByTime(1);
    sockets[10]!.open();
    expect(client.getState()).toBe('online');
    expect(sockets[10]!.sent).toEqual([
      { type: 'subscribe', channel: 'metrics' },
      { type: 'subscribe', channel: 'logs:abc' },
    ]);
    client.close();
  });

  it('unsubscribes when the last listener leaves', () => {
    const { client, sockets } = fakeSocketClient();
    const a = client.subscribe('containers', () => {});
    const b = client.subscribe('containers', () => {});
    sockets[0]!.open();
    a();
    expect(sockets[0]!.sent).toHaveLength(1);
    b();
    expect(sockets[0]!.sent).toEqual([
      { type: 'subscribe', channel: 'containers' },
      { type: 'unsubscribe', channel: 'containers' },
    ]);
    client.close();
  });
});

describe('hooks', () => {
  it('useChannel returns the latest message data for its channel', () => {
    const { client, sockets } = fakeSocketClient();
    const { result } = renderHook(() => useChannel<MetricsSnapshot>('metrics'), {
      wrapper: wrapperFor(client),
    });
    expect(result.current).toBeUndefined();
    act(() => {
      sockets[0]!.open();
      sockets[0]!.receive({ type: 'metrics', data: metrics });
    });
    expect(result.current).toEqual(metrics);
    client.close();
  });

  it('useLogLines keeps at most `cap` lines, dropping the oldest, and resets on reconnect', () => {
    vi.useFakeTimers();
    const { client, sockets } = fakeSocketClient();
    const { result } = renderHook(() => useLogLines('abc', 3), { wrapper: wrapperFor(client) });
    act(() => {
      sockets[0]!.open();
      sockets[0]!.receive({ type: 'log', containerId: 'abc', lines: ['1', '2'] });
      sockets[0]!.receive({ type: 'log', containerId: 'other', lines: ['x'] });
      sockets[0]!.receive({ type: 'log', containerId: 'abc', lines: ['3', '4'] });
    });
    expect(result.current).toEqual(['2', '3', '4']);

    // The server replays its tail after a re-subscribe, so the old lines must go.
    act(() => {
      sockets[0]!.drop();
      vi.advanceTimersByTime(1000);
      sockets[1]!.open();
    });
    expect(result.current).toEqual([]);
    client.close();
  });

  it('useLogLines with no container subscribes to nothing', () => {
    const { client, sockets } = fakeSocketClient();
    const { result } = renderHook(() => useLogLines(null), { wrapper: wrapperFor(client) });
    expect(result.current).toEqual([]);
    expect(sockets).toHaveLength(0);
  });

  it('useConnection follows the socket state', () => {
    const { client, sockets } = fakeSocketClient();
    const { result } = renderHook(() => useConnection(), { wrapper: wrapperFor(client) });
    client.subscribe('metrics', () => {});
    expect(result.current).toBe('online');
    act(() => sockets[0]!.drop());
    expect(result.current).toBe('reconnecting');
    client.close();
  });
});
