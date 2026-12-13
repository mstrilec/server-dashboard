import type { MetricsSnapshot } from '@sd/shared';
import { act, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
  afterEach(() => vi.useRealTimers());

  function setup(routes: Record<string, unknown> = {}) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        jsonResponse(200, routes[String(url)] ?? { timezone: 'Europe/Kyiv' }),
      ),
    );
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<MoodWindow />, { socket: client });
    act(() => sockets[0]!.open());
    return (data: MetricsSnapshot) => act(() => sockets[0]!.receive({ type: 'metrics', data }));
  }

  it('is calm before any snapshot', () => {
    setup();
    expect(screen.getByText('Mood: calm')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'calm' })).toBeInTheDocument();
  });

  it('sweats on a hot average and stays until it cools under 60%', () => {
    const push = setup();
    push(snapshot(NOON, 80));
    expect(screen.getByText('Mood: sweating: cpu 80%')).toBeInTheDocument();
    push(snapshot(NOON + 5_000, 62)); // avg 71
    expect(screen.getByText(/sweating/)).toBeInTheDocument();
    push(snapshot(NOON + 60_000, 20)); // the old samples left the 30 s window
    expect(screen.getByText('Mood: calm')).toBeInTheDocument();
  });

  it('names the temperature when that is the cause', () => {
    const push = setup();
    push(snapshot(NOON, 10, 82.4));
    expect(screen.getByText('Mood: sweating: 82°C')).toBeInTheDocument();
  });

  it('sleeps at night', () => {
    const push = setup();
    push(snapshot(Date.UTC(2026, 11, 10, 23, 30), 5));
    expect(screen.getByText('Mood: sleeping')).toBeInTheDocument();
  });

  it('shows four vitals with their values', () => {
    const push = setup({ '/api/disk/smart': { configured: false } });
    push(
      Object.assign(snapshot(NOON, 7, 42), {
        memory: { usedBytes: 39, totalBytes: 100 },
      }),
    );
    for (const label of ['energy', 'fullness', 'health', 'warmth']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('93%')).toBeInTheDocument();
    expect(screen.getByText('61%')).toBeInTheDocument();
    expect(screen.getByText('42°C')).toBeInTheDocument();
  });

  it('shows dashes with no snapshot, no smart and no temperature', () => {
    const push = setup({ '/api/disk/smart': { configured: false } });
    expect(screen.getAllByText('—')).toHaveLength(4);
    push(snapshot(NOON, 7, null));
    expect(screen.queryByText('NaN%')).not.toBeInTheDocument();
    expect(screen.getByText('—', { selector: '[data-vital="health"] *' })).toBeInTheDocument();
    expect(screen.getByText('—', { selector: '[data-vital="warmth"] *' })).toBeInTheDocument();
  });

  it('draws an empty 48-cell strip without history', () => {
    setup({ '/api/metrics/history': [] });
    const strip = screen.getByRole('list', { name: 'mood · 24 h' });
    const cells = within(strip).getAllByRole('listitem');
    expect(cells).toHaveLength(48);
    expect(cells[0]!.style.background).toBe('var(--s0)');
  });

  it('colours the strip by mood with a time title', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 10, 12, 10));
    const at = Date.UTC(2026, 11, 10, 1, 5); // 03:05 Kyiv
    const day = Date.UTC(2026, 11, 10, 9, 5);
    setup({
      '/api/metrics/history': [
        { at, cpu: 5, memUsedBytes: 1, tempC: 40, rxBps: 0, txBps: 0 },
        { at: day, cpu: 85, memUsedBytes: 1, tempC: 40, rxBps: 0, txBps: 0 },
      ],
    });
    const sleepCell = await screen.findByTitle('03:00 · sleeping');
    expect(sleepCell.style.background).toBe('var(--s1)');
    expect(screen.getByTitle('11:00 · sweating').style.background).toBe('var(--bad)');
  });

  it('pulse line dash covers the whole line, so the reduced-motion end state is full', () => {
    setup();
    const css = readFileSync(resolve(import.meta.dirname, '../src/styles/motion.css'), 'utf8');
    const rule = css.match(/\.pulse-line\s*{([^}]*)}/)![1]!;
    const dash = Number(/stroke-dasharray:\s*(\d+)/.exec(rule)![1]);
    expect(dash).toBeGreaterThanOrEqual(1200);
    expect(rule).toMatch(/stroke-dashoffset:\s*0\s*;/);
    expect(css).toMatch(new RegExp(`@keyframes ecg {\\s*from {\\s*stroke-dashoffset: ${dash};`));
    expect(screen.getByRole('img', { name: 'pulse' }).querySelector('polyline')).toHaveClass(
      'pulse-line',
    );
  });
});
