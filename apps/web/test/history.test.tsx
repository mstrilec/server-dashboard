import type {
  ActivityDay,
  ChatMessage,
  HistoryEvent,
  PlayerDetail,
  PlayerTotal,
  SystemInfo,
  TpsPoint,
} from '@sd/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDuration } from '../src/lib/format';
import {
  activityLevel,
  activityWeeks,
  eventText,
  nextBefore,
  PAGE_SIZE,
  worstLags,
} from '../src/lib/history';
import { ChatLog } from '../src/pages/history/ChatLog';
import { EventFeed } from '../src/pages/history/EventFeed';
import { HistoryPage } from '../src/pages/history/HistoryPage';
import { PlayerCard } from '../src/pages/history/PlayerCard';
import { PlayerHours } from '../src/pages/history/PlayerHours';
import { TpsChart } from '../src/pages/history/TpsChart';
import { jsonResponse, renderWithProviders } from './utils';

const TZ = 'Europe/Kyiv';
/** Kyiv wall clock in December (UTC+2) → epoch ms. */
const kyiv = (day: number, hour: number, minute: number) =>
  Date.UTC(2026, 11, day, hour - 2, minute);

const INFO: SystemInfo = {
  hostname: 'strlts-server',
  user: 'maksym',
  kernel: null,
  dockerVersion: null,
  timezone: TZ,
};

const event = (
  id: number,
  at: number,
  kind: HistoryEvent['kind'],
  player: string | null = null,
  text: string | null = null,
): HistoryEvent => ({ id, at, kind, player, text });

type Handler = (url: URL) => Response | undefined;

/** fetch stub routed by pathname; unknown paths answer 404. */
function mockApi(routes: Record<string, unknown | Handler>) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), 'http://test');
    const route = routes[url.pathname];
    const res = typeof route === 'function' ? (route as Handler)(url) : undefined;
    if (res) return res;
    if (route !== undefined && typeof route !== 'function') return jsonResponse(200, route);
    return jsonResponse(404, { error: 'not_found', message: 'Немає такого' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const calls = (fetchMock: ReturnType<typeof mockApi>, path: string) =>
  fetchMock.mock.calls
    .map(([input]) => new URL(String(input), 'http://test'))
    .filter((u) => u.pathname === path);

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

describe('formatDuration', () => {
  it('shows hours and floored minutes, hours omitted when zero', () => {
    expect(formatDuration(51600)).toBe('14 h 20 min');
    expect(formatDuration(45 * 60 + 59)).toBe('45 min');
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(59)).toBe('0 min');
    expect(formatDuration(3 * 3600)).toBe('3 h');
    expect(formatDuration(3 * 3600 + 20 * 60)).toBe('3 h 20 min');
  });
});

describe('eventText', () => {
  const at = kyiv(10, 17, 11);
  it('names joins, leaves, advancements and server starts', () => {
    expect(eventText(event(1, at, 'join', 'Steve_01'))).toBe('Steve_01 зайшов у гру');
    expect(eventText(event(1, at, 'leave', 'Steve_01'))).toBe('Steve_01 вийшов');
    expect(eventText(event(1, at, 'advancement', 'ded_control', 'Machine Speedup'))).toBe(
      'ded_control — [Machine Speedup]',
    );
    expect(eventText(event(1, at, 'server_start'))).toBe('сервер запущено');
    expect(eventText(event(1, at, 'server_stop'))).toBe('сервер зупинено');
  });

  it('rounds lags to whole seconds, at least 1 s', () => {
    expect(eventText(event(1, at, 'lag', null, '9055'))).toBe('лаг 9 с');
    expect(eventText(event(1, at, 'lag', null, '200'))).toBe('лаг 1 с');
    expect(eventText(event(1, at, 'lag', null, '2600'))).toBe('лаг 3 с');
  });

  it('decodes every nightly restart outcome and never throws on junk', () => {
    const restart = (text: string | null) => eventText(event(1, at, 'restart', null, text));
    expect(restart('ok 180')).toBe('нічний перезапуск: готово за 3 min');
    expect(restart('cancelled_save')).toBe('нічний перезапуск: скасовано: світ не зберігся');
    expect(restart('skipped_stopped')).toBe('нічний перезапуск: пропущено: сервер вимкнений');
    expect(restart('cancelled_manual')).toBe('нічний перезапуск: скасовано вручну');
    expect(restart('failed_timeout')).toBe('нічний перезапуск: не піднявся за 15 хв');
    expect(restart('exploded')).toBe('нічний перезапуск');
    expect(restart(null)).toBe('нічний перезапуск');
    // a known outcome is shown whatever follows it; a fractional duration is floored
    expect(restart('ok abc')).toBe('нічний перезапуск: готово');
    expect(restart('ok 59.9')).toBe('нічний перезапуск: готово за 59 с');
    expect(restart('cancelled_save extra words')).toBe(
      'нічний перезапуск: скасовано: світ не зберігся',
    );
  });
});

describe('activity grid maths', () => {
  it('has five levels: 0 for no play, else ceil(4·s/max) clamped to 1–4', () => {
    expect(activityLevel(0, 1000)).toBe(0);
    expect(activityLevel(1, 1000)).toBe(1);
    expect(activityLevel(250, 1000)).toBe(1);
    expect(activityLevel(251, 1000)).toBe(2);
    expect(activityLevel(700, 1000)).toBe(3);
    expect(activityLevel(1000, 1000)).toBe(4);
  });

  it('lays days out in Monday-first weeks from the Monday on or before the first day', () => {
    // 2026-12-10 is a Thursday.
    const days: ActivityDay[] = [
      { day: '2026-12-10', seconds: 60 },
      { day: '2026-12-11', seconds: 0 },
      { day: '2026-12-14', seconds: 120 },
    ];
    const weeks = activityWeeks(days);
    expect(weeks).toHaveLength(2);
    expect(weeks[0]!.map((c) => c?.day ?? null)).toEqual([
      null,
      null,
      null,
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]);
    expect(weeks[0]![5]).toEqual({ day: '2026-12-12', seconds: 0 });
    expect(weeks[1]![0]).toEqual({ day: '2026-12-14', seconds: 120 });
    expect(weeks[1]!.slice(1)).toEqual([null, null, null, null, null, null]);
  });
});

describe('worstLags', () => {
  it('takes the three biggest lags', () => {
    const lags = [
      event(1, kyiv(10, 9, 0), 'lag', null, '2100'),
      event(2, kyiv(10, 17, 11), 'lag', null, '9055'),
      event(3, kyiv(10, 12, 30), 'lag', null, '4000'),
      event(4, kyiv(10, 14, 5), 'lag', null, '3000'),
    ];
    expect(worstLags(lags).map((l) => l.id)).toEqual([2, 3, 4]);
  });
});

describe('nextBefore', () => {
  it('points past the last row by time and id, so rows sharing its ms are not skipped', () => {
    const page = Array.from({ length: PAGE_SIZE }, (_, i) => ({ id: 500 - i, at: 1000 }));
    expect(nextBefore(page)).toEqual({ before: 1000, beforeId: 500 - PAGE_SIZE + 1 });
    expect(nextBefore(page.slice(1))).toBeUndefined();
  });
});

describe('TpsChart', () => {
  it('lists the worst moments in the server time zone', async () => {
    const now = Date.now();
    const lagAt = kyiv(10, 17, 11);
    const tps: TpsPoint[] = [
      { at: now - 120_000, tps: 20, mspt: 12, worstDim: 'minecraft:overworld', worstTps: 20 },
      { at: now - 60_000, tps: 18.5, mspt: 40, worstDim: 'minecraft:overworld', worstTps: 18.5 },
    ];
    const fetchMock = mockApi({
      '/api/history/tps': tps,
      '/api/history/events': [
        event(2, lagAt, 'lag', null, '9055'),
        event(1, lagAt - 3600_000, 'lag', null, '2500'),
      ],
    });
    renderWithProviders(<TpsChart tz={TZ} />);
    expect(await screen.findByText('17:11 лаг 9 с')).toBeInTheDocument();
    expect(screen.getByText('16:11 лаг 3 с')).toBeInTheDocument();
    const lagQuery = calls(fetchMock, '/api/history/events')[0]!;
    expect(lagQuery.searchParams.get('kind')).toBe('lag');
    expect(lagQuery.searchParams.get('limit')).toBe('200');
    expect(Number(lagQuery.searchParams.get('since'))).toBeGreaterThan(now - 24 * 3600_000 - 5000);
  });

  it('says there is no data yet instead of an empty frame', async () => {
    mockApi({ '/api/history/tps': [], '/api/history/events': [] });
    renderWithProviders(<TpsChart tz={TZ} />);
    expect(await screen.findByText('даних ще немає')).toBeInTheDocument();
  });

  it('shows the API error inside the window', async () => {
    mockApi({
      '/api/history/tps': () => jsonResponse(500, { error: 'x', message: 'База не читається' }),
      '/api/history/events': [],
    });
    renderWithProviders(<TpsChart tz={TZ} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('База не читається');
  });
});

describe('PlayerHours', () => {
  const totals: PlayerTotal[] = [
    { player: 'Steve_01', seconds: 3600, sessions: 2, lastSeen: 0 },
    { player: 'ded_control', seconds: 51600, sessions: 9, lastSeen: 0 },
  ];

  it('lists players by time and switches the range', async () => {
    const fetchMock = mockApi({ '/api/history/players': totals });
    const onPlayer = vi.fn();
    renderWithProviders(<PlayerHours onPlayer={onPlayer} />);
    const leader = await screen.findByRole('button', { name: 'ded_control' });
    expect(screen.getByText('14 h 20 min')).toBeInTheDocument();
    expect(screen.getByText('1 h')).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('ded_control');
    expect(calls(fetchMock, '/api/history/players')[0]!.searchParams.get('range')).toBe('week');

    await userEvent.click(leader);
    expect(onPlayer).toHaveBeenCalledWith('ded_control');

    await userEvent.click(screen.getByRole('radio', { name: 'увесь час' }));
    await waitFor(() =>
      expect(calls(fetchMock, '/api/history/players').at(-1)!.searchParams.get('range')).toBe(
        'all',
      ),
    );
  });
});

describe('EventFeed', () => {
  it('shows a cancelled nightly restart in Ukrainian', async () => {
    mockApi({
      '/api/history/events': [
        event(3, kyiv(10, 4, 55), 'restart', null, 'cancelled_save'),
        event(2, kyiv(10, 1, 12), 'join', 'Steve_01'),
      ],
    });
    renderWithProviders(<EventFeed tz={TZ} day={null} onClearDay={() => {}} onPlayer={() => {}} />);
    expect(
      await screen.findByText('нічний перезапуск: скасовано: світ не зберігся'),
    ).toBeInTheDocument();
    expect(screen.getByText('04:55')).toBeInTheDocument();
    const join = screen.getByRole('button', { name: 'Steve_01' }).closest('li')!;
    expect(join).toHaveTextContent('Steve_01 зайшов у гру');
  });

  it('«ще» asks for events before the oldest one and hides after a short page', async () => {
    const first = Array.from({ length: 50 }, (_, i) =>
      event(100 - i, kyiv(10, 20, 0) - i * 60_000, 'join', 'Alex'),
    );
    const oldest = first.at(-1)!.at;
    const fetchMock = mockApi({
      '/api/history/events': (url: URL) =>
        jsonResponse(
          200,
          url.searchParams.get('before') === null
            ? first
            : [event(1, oldest - 3600_000, 'server_start')],
        ),
    });
    renderWithProviders(<EventFeed tz={TZ} day={null} onClearDay={() => {}} onPlayer={() => {}} />);

    await userEvent.click(await screen.findByRole('button', { name: 'ще' }));

    expect(await screen.findByText('сервер запущено')).toBeInTheDocument();
    const urls = calls(fetchMock, '/api/history/events');
    expect(urls[0]!.searchParams.get('limit')).toBe('50');
    expect(urls[1]!.searchParams.get('before')).toBe(String(oldest));
    expect(urls[1]!.searchParams.get('beforeId')).toBe(String(first.at(-1)!.id));
    expect(screen.queryByRole('button', { name: 'ще' })).not.toBeInTheDocument();
  });

  it('keeps other windows working when its own request fails', async () => {
    mockApi({
      '/api/history/events': () => jsonResponse(500, { error: 'x', message: 'База не читається' }),
    });
    renderWithProviders(<EventFeed tz={TZ} day={null} onClearDay={() => {}} onPlayer={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('База не читається');
  });
});

describe('ChatLog', () => {
  const all: PlayerTotal[] = [
    { player: 'Alex', seconds: 60, sessions: 1, lastSeen: 0 },
    { player: 'Steve_01', seconds: 120, sessions: 1, lastSeen: 0 },
  ];

  it('renders messages as text, never as HTML', async () => {
    const chat: ChatMessage[] = [{ id: 1, at: kyiv(10, 18, 2), player: 'Alex', text: '<b>x</b>' }];
    mockApi({ '/api/history/chat': chat, '/api/history/players': all });
    const { container } = renderWithProviders(
      <ChatLog tz={TZ} day={null} onClearDay={() => {}} onPlayer={() => {}} />,
    );
    expect(await screen.findByText('<b>x</b>')).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  it('filters by player and debounced search text', async () => {
    const fetchMock = mockApi({ '/api/history/chat': [], '/api/history/players': all });
    renderWithProviders(<ChatLog tz={TZ} day={null} onClearDay={() => {}} onPlayer={() => {}} />);
    const select = await screen.findByRole('combobox', { name: 'гравець' });
    await screen.findByRole('option', { name: 'Steve_01' });
    await userEvent.selectOptions(select, 'Steve_01');
    await waitFor(() =>
      expect(calls(fetchMock, '/api/history/chat').at(-1)!.searchParams.get('player')).toBe(
        'Steve_01',
      ),
    );
    await userEvent.type(screen.getByRole('searchbox', { name: 'пошук у чаті' }), 'діаманти');
    await waitFor(() =>
      expect(calls(fetchMock, '/api/history/chat').at(-1)!.searchParams.get('q')).toBe('діаманти'),
    );
    // Debounced: no request per keystroke.
    expect(
      calls(fetchMock, '/api/history/chat').filter((u) => u.searchParams.get('q') !== null),
    ).toHaveLength(1);
  });
});

describe('PlayerCard', () => {
  const detail: PlayerDetail = {
    player: 'ded_control',
    firstSeen: kyiv(26, 19, 4) - 45 * 86400_000,
    lastSeen: kyiv(10, 23, 40),
    totalSeconds: 51600,
    sessions: [
      { start: kyiv(10, 21, 0), end: null },
      { start: kyiv(9, 18, 30), end: kyiv(9, 20, 15) },
    ],
    advancements: [
      { at: kyiv(1, 12, 0), title: 'Stone Age', type: 'advancement' },
      { at: kyiv(9, 19, 0), title: 'Machine Speedup', type: 'challenge' },
    ],
  };

  it('shows totals, sessions and advancements newest first', async () => {
    mockApi({ '/api/history/players/ded_control': detail });
    renderWithProviders(<PlayerCard nick="ded_control" tz={TZ} onClose={() => {}} />);
    const dialog = await screen.findByRole('dialog', { name: 'ded_control' });
    expect(await within(dialog).findByText('14 h 20 min')).toBeInTheDocument();
    expect(within(dialog).getByText('Thu 10 Dec 23:40')).toBeInTheDocument();
    expect(within(dialog).getByText('10 Dec 21:00–у грі')).toBeInTheDocument();
    expect(within(dialog).getByText('9 Dec 18:30–20:15')).toBeInTheDocument();
    const titles = within(dialog)
      .getAllByTestId('advancement')
      .map((li) => li.textContent);
    expect(titles[0]).toContain('Machine Speedup');
    expect(titles[0]).toContain('виклик');
    expect(titles[1]).toContain('Stone Age');
    expect(titles[1]).toContain('досягнення');
  });

  it('says an unknown player is not in the history', async () => {
    mockApi({});
    renderWithProviders(<PlayerCard nick="Alex" tz={TZ} onClose={() => {}} />);
    expect(await screen.findByText('Такого гравця в історії немає')).toBeInTheDocument();
  });
});

describe('HistoryPage', () => {
  it('a day in the activity grid filters the chat and the event feed', async () => {
    const fetchMock = mockApi({
      '/api/system': INFO,
      '/api/history/players': [{ player: 'Alex', seconds: 12000, sessions: 1, lastSeen: 0 }],
      '/api/history/activity': [
        { day: '2026-12-09', seconds: 0 },
        { day: '2026-12-10', seconds: 12000 },
      ],
      '/api/history/tps': [],
      '/api/history/events': [],
      '/api/history/chat': [],
    });
    renderWithProviders(<HistoryPage />);

    const cell = await screen.findByRole('button', { name: '10 Dec: 3 h 20 min' });
    expect(cell).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(cell);
    expect(cell).toHaveAttribute('aria-pressed', 'true');

    await waitFor(() =>
      expect(calls(fetchMock, '/api/history/chat').at(-1)!.searchParams.get('day')).toBe(
        '2026-12-10',
      ),
    );
    await waitFor(() => {
      const feed = calls(fetchMock, '/api/history/events').filter(
        (u) => u.searchParams.get('kind') === null,
      );
      expect(feed.at(-1)!.searchParams.get('since')).toBe(String(kyiv(10, 0, 0)));
      expect(feed.at(-1)!.searchParams.get('before')).toBe(String(kyiv(11, 0, 0)));
    });
    expect(screen.getAllByRole('button', { name: /день: 10 Dec/ })).toHaveLength(2);

    // A second click clears the filter.
    await userEvent.click(cell);
    expect(cell).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() =>
      expect(calls(fetchMock, '/api/history/chat').at(-1)!.searchParams.get('day')).toBeNull(),
    );
    expect(screen.queryByRole('button', { name: /день: 10 Dec/ })).not.toBeInTheDocument();
  });

  it('stacks the two columns independently from 1024 px, in phone order below', async () => {
    mockApi({
      '/api/system': INFO,
      '/api/history/players': [],
      '/api/history/activity': [],
      '/api/history/tps': [],
      '/api/history/events': [],
      '/api/history/chat': [],
    });
    renderWithProviders(<HistoryPage />);
    const region = (name: string) => screen.getByRole('region', { name });
    await screen.findByRole('region', { name: 'чат' });

    const main = region('активність').parentElement!;
    const side = region('хто скільки грав').parentElement!;
    expect(main).not.toBe(side);
    expect(main).toHaveClass('contents', 'lg:col-span-8', 'lg:flex-col');
    expect(side).toHaveClass('contents', 'lg:col-span-4', 'lg:flex-col');
    expect([...main.children]).toEqual([
      region('активність'),
      region('tps за добу'),
      region('події'),
    ]);
    expect([...side.children]).toEqual([region('хто скільки грав'), region('чат')]);

    // Below lg the wrappers are `contents`: `order` gives activity, hours, TPS, feed, chat.
    const order = (name: string) => /max-lg:order-(\d)/.exec(region(name).className)?.[1];
    expect(['активність', 'хто скільки грав', 'tps за добу', 'події', 'чат'].map(order)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
  });

  it('opens the player card from the hours list', async () => {
    mockApi({
      '/api/system': INFO,
      '/api/history/players': [{ player: 'Alex', seconds: 12000, sessions: 1, lastSeen: 0 }],
      '/api/history/activity': [],
      '/api/history/tps': [],
      '/api/history/events': [],
      '/api/history/chat': [],
    });
    renderWithProviders(<HistoryPage />);
    const hours = await screen.findByRole('region', { name: 'хто скільки грав' });
    await userEvent.click(await within(hours).findByRole('button', { name: 'Alex' }));
    expect(await screen.findByText('Такого гравця в історії немає')).toBeInTheDocument();
  });
});
