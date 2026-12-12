import type { MetricsSnapshot } from '@sd/shared';
import { act, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MoodWindow } from '../src/pages/overview/MoodWindow';
import { fakeSocketClient, jsonResponse, renderWithProviders } from './utils';

const NOON = Date.UTC(2026, 11, 10, 12);

function snapshot(at: number, percent: number, temperatureC: number | null = 40): MetricsSnapshot {
  return {
    at,
    cpu: { percent, model: 'i5', cores: 6 },
    memory: { usedBytes: 1, totalBytes: 2 },
    disk: { usedBytes: 1, totalBytes: 2, availBytes: 1 },
    temperatureC,
    network: { rxBytesPerSec: 0, txBytesPerSec: 0 },
    uptimeSec: 1,
    os: 'Ubuntu',
  };
}

describe('MoodWindow', () => {
  function setup() {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { timezone: 'Europe/Kyiv' })),
    );
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<MoodWindow />, { socket: client });
    act(() => sockets[0]!.open());
    return (data: MetricsSnapshot) => act(() => sockets[0]!.receive({ type: 'metrics', data }));
  }

  it('is calm before any snapshot', () => {
    setup();
    expect(screen.getByText('Настрій: спокійний')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'спокійний' })).toBeInTheDocument();
  });

  it('sweats on a hot average and stays until it cools under 60%', () => {
    const push = setup();
    push(snapshot(NOON, 80));
    expect(screen.getByText('Настрій: пітніє: cpu 80%')).toBeInTheDocument();
    push(snapshot(NOON + 5_000, 62)); // avg 71
    expect(screen.getByText(/пітніє/)).toBeInTheDocument();
    push(snapshot(NOON + 60_000, 20)); // the old samples left the 30 s window
    expect(screen.getByText('Настрій: спокійний')).toBeInTheDocument();
  });

  it('names the temperature when that is the cause', () => {
    const push = setup();
    push(snapshot(NOON, 10, 82.4));
    expect(screen.getByText('Настрій: пітніє: 82°C')).toBeInTheDocument();
  });

  it('sleeps at night', () => {
    const push = setup();
    push(snapshot(Date.UTC(2026, 11, 10, 23, 30), 5));
    expect(screen.getByText('Настрій: спить')).toBeInTheDocument();
  });
});
