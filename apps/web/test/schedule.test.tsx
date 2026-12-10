import type { ScheduleState } from '@sd/shared';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatCountdown, formatIn } from '../src/lib/schedule';
import { ScheduleWindow } from '../src/pages/minecraft/ScheduleWindow';
import { ScheduleWidget } from '../src/pages/overview/ScheduleWidget';
import { jsonResponse, renderWithProviders } from './utils';

const STATE: ScheduleState = {
  settings: { enabled: true, time: '05:00' },
  nextRunAt: Date.now() + 41_712_000,
  phase: 'idle',
  lastResult: null,
};

/** GET answers `state`; PUT answers `put(body)`; returns the PUT bodies seen. */
function mockSchedule(
  state: ScheduleState,
  put: (body: unknown) => Response = (b) => jsonResponse(200, { ...state, settings: b }),
) {
  const puts: unknown[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== '/api/minecraft/schedule') return jsonResponse(404, {});
    if (init?.method === 'PUT') {
      const body = JSON.parse(String(init.body));
      puts.push(body);
      return put(body);
    }
    return jsonResponse(200, state);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { puts, fetchMock };
}

afterEach(() => vi.unstubAllGlobals());

describe('schedule formatting', () => {
  it('formats the countdown as HH:MM:SS', () => {
    expect(formatCountdown(41_712_000)).toBe('11:35:12');
    expect(formatCountdown(299_000)).toBe('00:04:59');
    expect(formatCountdown(-5)).toBe('00:00:00');
    expect(formatCountdown(100 * 3600_000)).toBe('100:00:00');
  });

  it('says how long it is until the restart', () => {
    expect(formatIn(41_712_000)).toBe('через 11 год 35 хв');
    expect(formatIn(35 * 60_000)).toBe('через 35 хв');
    expect(formatIn(5_000)).toBe('через 1 хв');
    expect(formatIn(0)).toBe('зараз');
    expect(formatIn(-1)).toBe('зараз');
  });
});

describe('ScheduleWindow', () => {
  it('shows the next run, the zone and the switch', async () => {
    mockSchedule(STATE);
    renderWithProviders(<ScheduleWindow />);
    expect(await screen.findByText('наступний: через 11 год 35 хв')).toBeInTheDocument();
    expect(screen.getByText('за Києвом')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'перезапуск щодня' })).toBeChecked();
    expect(screen.getByLabelText('час перезапуску')).toHaveValue('05:00');
  });

  it('turning it off sends the PUT with the saved time', async () => {
    const { puts } = mockSchedule(STATE);
    renderWithProviders(<ScheduleWindow />);
    await userEvent.click(await screen.findByRole('switch', { name: 'перезапуск щодня' }));
    await waitFor(() => expect(puts).toEqual([{ enabled: false, time: '05:00' }]));
    expect(await screen.findByText('наступний: вимкнено')).toBeInTheDocument();
  });

  it('saves the time on blur only, once', async () => {
    const { puts } = mockSchedule(STATE);
    renderWithProviders(<ScheduleWindow />);
    const input = await screen.findByLabelText('час перезапуску');
    fireEvent.change(input, { target: { value: '00:00' } });
    fireEvent.change(input, { target: { value: '04:00' } });
    expect(puts).toEqual([]);
    fireEvent.blur(input);
    await waitFor(() => expect(puts).toEqual([{ enabled: true, time: '04:00' }]));
    fireEvent.blur(input);
    expect(puts).toHaveLength(1);
  });

  it('saves the time on Enter', async () => {
    const { puts } = mockSchedule(STATE);
    renderWithProviders(<ScheduleWindow />);
    const input = await screen.findByLabelText('час перезапуску');
    fireEvent.change(input, { target: { value: '04:30' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(puts).toEqual([{ enabled: true, time: '04:30' }]));
  });

  it('shows the server message under the field on a 400', async () => {
    mockSchedule(STATE, () =>
      jsonResponse(400, { error: 'bad_request', message: 'Час має бути у форматі ГГ:ХХ' }),
    );
    renderWithProviders(<ScheduleWindow />);
    const input = await screen.findByLabelText('час перезапуску');
    fireEvent.change(input, { target: { value: '04:30' } });
    fireEvent.blur(input);
    expect(await screen.findByRole('alert')).toHaveTextContent('Час має бути у форматі ГГ:ХХ');
  });

  it.each([
    ['countdown', 'попереджаю гравців…'],
    ['saving', 'зберігаю світ…'],
    ['restarting', 'перезапускаю…'],
    ['waiting', 'чекаю, поки підніметься…'],
  ] as const)('shows the %s phase', async (phase, text) => {
    mockSchedule({ ...STATE, phase });
    renderWithProviders(<ScheduleWindow />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('shows the last result with the shared restart text', async () => {
    mockSchedule({
      ...STATE,
      lastResult: { at: Date.parse('2026-12-10T03:05:00Z'), outcome: 'ok', durationSec: 180 },
    });
    renderWithProviders(<ScheduleWindow />);
    expect(
      await screen.findByText(/остання подія: нічний перезапуск: готово за 3 хв/),
    ).toBeInTheDocument();
  });

  it('shows a load failure inside the window', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(500, { error: 'x', message: 'збій' })),
    );
    renderWithProviders(<ScheduleWindow />);
    expect(await screen.findByRole('alert')).toHaveTextContent('збій');
  });
});

describe('ScheduleWidget', () => {
  it('counts down and lists the warnings from the setting', async () => {
    mockSchedule({
      ...STATE,
      settings: { enabled: true, time: '04:30' },
      nextRunAt: Date.now() + 41_712_000,
    });
    renderWithProviders(<ScheduleWidget />);
    expect(await screen.findByText('04:25 «через 5 хв»')).toBeInTheDocument();
    expect(screen.getByText('04:29 «через 1 хв»')).toBeInTheDocument();
    expect(screen.getByText('04:30 save-all → стоп → старт')).toBeInTheDocument();
    expect(screen.getByText(/^11:3[45]:\d\d$/)).toBeInTheDocument();
  });

  it('wraps the warning times over midnight', async () => {
    mockSchedule({ ...STATE, settings: { enabled: true, time: '00:03' } });
    renderWithProviders(<ScheduleWidget />);
    expect(await screen.findByText('23:58 «через 5 хв»')).toBeInTheDocument();
    expect(screen.getByText('00:02 «через 1 хв»')).toBeInTheDocument();
  });

  it('says it is off', async () => {
    mockSchedule({ ...STATE, settings: { enabled: false, time: '05:00' }, nextRunAt: null });
    renderWithProviders(<ScheduleWidget />);
    expect(await screen.findByText('вимкнено')).toBeInTheDocument();
    expect(screen.queryByText(/save-all/)).not.toBeInTheDocument();
  });

  it('ticks every second', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockSchedule({ ...STATE, nextRunAt: Date.now() + 10_000 });
      renderWithProviders(<ScheduleWidget />);
      expect(await screen.findByText('00:00:10')).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(screen.getByText('00:00:07')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
