import type {
  HallOfFameEntry,
  PackAward,
  PackDetail,
  PackPlayerStats,
  PacksAll,
  PacksList,
  PackSummary,
} from '@sd/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../src/components/AppShell';
import { awardTitle, awardValue, formatHours } from '../src/lib/packs';
import { McTabs } from '../src/pages/minecraft/McTabs';
import { PacksPage } from '../src/pages/minecraft/packs/PacksPage';
import { jsonResponse, renderWithProviders, setViewportWidth } from './utils';

const GB = 1024 ** 3;

const alpha: PackSummary = {
  id: 'pack-alpha',
  current: true,
  period: { start: Date.UTC(2026, 9, 26, 12), end: null },
  loader: { name: 'NeoForge', version: '21.1.259' },
  mods: 2,
  worldBytes: 9.4 * GB,
  players: 4,
  totalHours: 495,
};
const beta: PackSummary = {
  id: 'pack-beta',
  current: false,
  period: { start: Date.UTC(2026, 0, 10, 12), end: Date.UTC(2026, 2, 20, 12) },
  loader: { name: 'Fabric', version: '0.19.2' },
  mods: 0,
  worldBytes: null,
  players: 2,
  totalHours: 12.5,
};
const gamma: PackSummary = {
  id: 'pack-gamma',
  current: false,
  period: null,
  loader: null,
  mods: 0,
  worldBytes: null,
  players: 0,
  totalHours: 0,
};

const player = (name: string, hours: number, extra: Partial<PackPlayerStats> = {}) => ({
  uuid: `uuid-${name}`,
  name,
  hours,
  deaths: 41,
  mobKills: 28140,
  blocksMined: 301000,
  itemsCrafted: 10,
  walkedKm: 1840,
  flownKm: 2072,
  swumKm: 0,
  ridKm: 0,
  jumps: 5,
  damageDealt: 1,
  damageTaken: 1,
  trades: 3,
  advancements: 612,
  lastSeen: Date.UTC(2026, 11, 1, 12),
  ...extra,
});

const awards: PackAward[] = [
  { kind: 'deaths', winner: { uuid: 'uuid-Alex', name: 'Alex' }, value: 187 },
  { kind: 'miner', winner: { uuid: 'uuid-Steve_01', name: 'Steve_01' }, value: 412000 },
  { kind: 'explorer', winner: { uuid: 'uuid-ded_control', name: 'ded_control' }, value: 3912 },
  { kind: 'slayer', winner: { uuid: 'uuid-ded_control', name: 'ded_control' }, value: 28140 },
  { kind: 'trader', winner: { uuid: 'uuid-Steve_02', name: 'Steve_02' }, value: 1204 },
  { kind: 'achiever', winner: null, value: 0 },
];

const detail: PackDetail = {
  summary: alpha,
  players: [
    player('ded_control', 212),
    player('Steve_01', 151, { deaths: 7 }),
    player('Alex', 94),
    player('Steve_02', 38),
  ],
  awards,
};

const hall: HallOfFameEntry[] = [
  { name: 'Steve_02', uuids: ['u2'], hours: { 'pack-alpha': 38 }, total: 38 },
  {
    name: 'ded_control',
    uuids: ['u1'],
    hours: { 'pack-alpha': 212, 'pack-beta': 8.5 },
    total: 220.5,
  },
  { name: 'Alex', uuids: ['u3'], hours: { 'pack-alpha': 94, 'pack-beta': 4 }, total: 98 },
];

const list: PacksList = { status: 'ok', current: 'pack-alpha', packs: [beta, alpha, gamma] };
const all: PacksAll = {
  status: 'ok',
  packs: [beta, alpha, gamma],
  hallOfFame: hall,
  awards,
  totals: { packs: 3, players: 3, hours: 507.5 },
};

function mockApi(routes: Record<string, { status?: number; body: unknown }>) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const route = routes[new URL(String(input), 'http://test').pathname];
    if (!route) return jsonResponse(404, { error: 'not_found', message: 'Not found' });
    return jsonResponse(route.status ?? 200, route.body);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const okRoutes = {
  '/api/packs': { body: list },
  '/api/packs/all': { body: all },
  '/api/packs/pack-alpha': { body: detail },
};

const paths = (m: ReturnType<typeof mockApi>) =>
  m.mock.calls.map(([i]) => new URL(String(i), 'http://test').pathname);

function renderPacks(route = '/minecraft/packs') {
  return renderWithProviders(
    <Routes>
      <Route path="/minecraft/packs" element={<PacksPage />} />
    </Routes>,
    { route },
  );
}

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

describe('helpers', () => {
  it('formatHours: one decimal below 10, whole above, grouped thousands', () => {
    expect(formatHours(3.5)).toBe('3.5 h');
    expect(formatHours(212.4)).toBe('212 h');
    expect(formatHours(0.1)).toBe('0.1 h');
    expect(formatHours(4120.6)).toBe('4 121 h');
  });

  it('formatHours: below 0.1 h is <0.1 h, also for 0', () => {
    expect(formatHours(0.09)).toBe('<0.1 h');
    expect(formatHours(0.0004)).toBe('<0.1 h');
    expect(formatHours(0)).toBe('<0.1 h');
  });

  it('awardValue: every award has a unit', () => {
    const v = (kind: PackAward['kind'], value: number) => awardValue({ kind, winner: null, value });
    expect(v('deaths', 103)).toBe('103 deaths');
    expect(v('miner', 412000)).toBe('412k blocks');
    expect(v('explorer', 3912)).toBe('3 912 km');
    expect(v('slayer', 340)).toBe('340 mobs');
    expect(v('trader', 1204)).toBe('1 204 trades');
    expect(v('achiever', 612)).toBe('612 advancements');
  });

  it('awardTitle', () => {
    expect(
      (['deaths', 'miner', 'explorer', 'slayer', 'trader', 'achiever'] as const).map(awardTitle),
    ).toEqual(['most deaths', 'top miner', 'explorer', 'mob slayer', 'trader', 'achiever']);
  });
});

describe('McTabs', () => {
  const shell = (route: string) => {
    mockApi({});
    renderWithProviders(
      <Routes>
        <Route
          path="*"
          element={
            <AppShell>
              <McTabs />
            </AppShell>
          }
        />
      </Routes>,
      { route },
    );
  };

  it('server is active on /minecraft, the menu item too', () => {
    shell('/minecraft');
    expect(screen.getByRole('link', { name: 'server' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'packs' })).not.toHaveAttribute('aria-current');
    const menu = screen.getByRole('navigation', { name: 'Menu' });
    expect(within(menu).getByRole('link', { name: 'Minecraft' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('packs is active on /minecraft/packs, the menu item too', () => {
    shell('/minecraft/packs');
    expect(screen.getByRole('link', { name: 'packs' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'server' })).not.toHaveAttribute('aria-current');
    const menu = screen.getByRole('navigation', { name: 'Menu' });
    expect(within(menu).getByRole('link', { name: 'Minecraft' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('PacksPage: all packs', () => {
  it('shows the timeline, the hall of fame sorted by total and six awards', async () => {
    mockApi(okRoutes);
    renderPacks();

    const timeline = await screen.findByRole('list', { name: 'pack timeline' });
    const items = within(timeline).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(['pack-beta', 'pack-alpha']);

    const table = screen.getByRole('table', { name: 'hall of fame' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['player', 'pack-beta', 'pack-alpha', 'pack-gamma', 'total']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[0]!.textContent)).toEqual([
      'ded_control',
      'Alex',
      'Steve_02',
    ]);
    const first = within(rows[0]!).getAllByRole('cell');
    expect(first.map((c) => c.textContent)).toEqual([
      'ded_control',
      '8.5 h',
      '212 h',
      '—',
      '221 h',
    ]);

    const awardsBox = screen.getByRole('region', { name: /awards/ });
    expect(within(awardsBox).getAllByRole('listitem')).toHaveLength(6);
    expect(within(awardsBox).getByText('most deaths')).toBeInTheDocument();
    expect(within(screen.getByLabelText('totals')).getByText('508 h')).toBeInTheDocument();
  });

  it('keeps the wide table inside its own horizontal scroller', async () => {
    setViewportWidth(375);
    mockApi(okRoutes);
    renderPacks();
    const table = await screen.findByRole('table', { name: 'hall of fame' });
    expect(table.closest('.overflow-x-auto')).not.toBeNull();
  });

  it('an unknown ?pack falls back to all packs without requesting it', async () => {
    const fetchMock = mockApi(okRoutes);
    renderPacks('/minecraft/packs?pack=x');
    expect(await screen.findByRole('table', { name: 'hall of fame' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(paths(fetchMock)).not.toContain('/api/packs/x');
    expect(screen.getByRole('button', { name: 'all packs' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

describe('PacksPage: one pack', () => {
  it('shows chips, facts, leaderboard, awards and the leader card', async () => {
    mockApi(okRoutes);
    renderPacks('/minecraft/packs?pack=pack-alpha');

    const facts = await screen.findByLabelText('pack facts');
    expect(screen.getByRole('button', { name: 'pack-alpha · now' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'all packs' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // current first, then by end of period
    expect(
      within(screen.getByRole('group', { name: 'packs' }))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['all packs', 'pack-alpha · now', 'pack-beta', 'pack-gamma']);
    for (const text of ['26 Oct 2026 – now', 'NeoForge 21.1.259', '2', '9.4 GB', '4', '495 h'])
      expect(within(facts).getByText(text)).toBeInTheDocument();

    const board = screen.getByRole('region', { name: /leaderboard/ });
    expect(
      within(board)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['ded_control', 'Steve_01', 'Alex', 'Steve_02']);
    expect(within(board).getByText('212 h')).toBeInTheDocument();

    const awardsBox = screen.getByRole('region', { name: /awards/ });
    expect(within(awardsBox).getAllByRole('listitem')).toHaveLength(6);
    expect(within(awardsBox).getByText(/187 deaths/)).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: '~/player · ded_control' })).toBeInTheDocument();
  });

  it('the player card shows every counter with units', async () => {
    const full = player('ded_control', 212, {
      itemsCrafted: 5120,
      swumKm: 12,
      ridKm: 340,
      jumps: 98000,
      damageDealt: 15400.4,
      damageTaken: 880,
      trades: 77,
    });
    mockApi({
      ...okRoutes,
      '/api/packs/pack-alpha': { body: { ...detail, players: [full] } },
    });
    renderPacks('/minecraft/packs?pack=pack-alpha');
    const card = await screen.findByRole('region', { name: '~/player · ded_control' });
    const rows = Object.fromEntries(
      within(card)
        .getAllByText(/./, { selector: 'dt' })
        .map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]),
    );
    expect(rows).toEqual({
      time: '212 h',
      deaths: '41',
      mobs: '28 140',
      mined: '301 000',
      crafted: '5 120',
      walked: '1 840 km',
      flown: '2 072 km',
      swum: '12 km',
      ridden: '340 km',
      jumps: '98 000',
      'damage dealt': '15 400 hp',
      'damage taken': '880 hp',
      trades: '77',
      advancements: '612',
      'last seen': expect.stringContaining('2026'),
    });
  });

  it('a click on another nick switches the player card', async () => {
    mockApi(okRoutes);
    renderPacks('/minecraft/packs?pack=pack-alpha');
    const board = await screen.findByRole('region', { name: /leaderboard/ });
    await userEvent.click(within(board).getByRole('button', { name: 'Steve_01' }));
    const card = screen.getByRole('region', { name: '~/player · Steve_01' });
    expect(within(card).getByText('7')).toBeInTheDocument();
  });

  it('a chip click selects the pack, all packs clears it', async () => {
    const fetchMock = mockApi(okRoutes);
    renderPacks();
    await screen.findByRole('table', { name: 'hall of fame' });
    await userEvent.click(screen.getByRole('button', { name: 'pack-alpha · now' }));
    await screen.findByLabelText('pack facts');
    expect(paths(fetchMock)).toContain('/api/packs/pack-alpha');
    await userEvent.click(screen.getByRole('button', { name: 'all packs' }));
    expect(await screen.findByRole('table', { name: 'hall of fame' })).toBeInTheDocument();
  });
});

describe('PacksPage: states', () => {
  it('scanning', async () => {
    mockApi({ '/api/packs': { body: { status: 'scanning' } } });
    renderPacks();
    expect(await screen.findByText('scanning packs…')).toBeInTheDocument();
  });

  it('not configured, also when the list answers 404', async () => {
    mockApi({ '/api/packs': { body: { status: 'not_configured' } } });
    renderPacks();
    expect(await screen.findByText('packs not configured')).toBeInTheDocument();
  });

  it('a 404 from /api/packs counts as not configured', async () => {
    mockApi({});
    renderPacks();
    await waitFor(() => expect(screen.getByText('packs not configured')).toBeInTheDocument());
  });
});

describe('PacksPage: polling and errors', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Answers the routes in turn; the last answer repeats. */
  function sequence(path: string, answers: { status?: number; body: unknown }[]) {
    let i = 0;
    const rest = { ...okRoutes } as Record<string, { status?: number; body: unknown }>;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const p = new URL(String(input), 'http://test').pathname;
      if (p === path) {
        const a = answers[Math.min(i++, answers.length - 1)]!;
        return jsonResponse(a.status ?? 200, a.body);
      }
      const route = rest[p];
      return route
        ? jsonResponse(route.status ?? 200, route.body)
        : jsonResponse(404, { error: 'not_found', message: 'Not found' });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('the scanning placeholder clears by itself, polling every 3 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = sequence('/api/packs', [
      { body: { status: 'scanning' } },
      { body: { status: 'scanning' } },
      { body: list },
    ]);
    renderPacks();
    expect(await screen.findByText('scanning packs…')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(paths(fetchMock).filter((p) => p === '/api/packs')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_500);
    await vi.advanceTimersByTimeAsync(3_100);
    expect(await screen.findByRole('table', { name: 'hall of fame' })).toBeInTheDocument();
    expect(screen.queryByText('scanning packs…')).not.toBeInTheDocument();
    const calls = paths(fetchMock).filter((p) => p === '/api/packs').length;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(paths(fetchMock).filter((p) => p === '/api/packs')).toHaveLength(calls);
  });

  it('a pack that answers 503 scanning is retried every 3 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    sequence('/api/packs/pack-alpha', [
      { status: 503, body: { error: 'scanning', message: 'Packs are still being scanned' } },
      { body: detail },
    ]);
    renderPacks('/minecraft/packs?pack=pack-alpha');
    await vi.advanceTimersByTimeAsync(500);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(3_100);
    expect(await screen.findByLabelText('pack facts')).toBeInTheDocument();
  });

  it('a failed refetch keeps showing the loaded data', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // scanning (polled) -> error -> ok: the error must not replace what was there.
    sequence('/api/packs', [
      { body: { status: 'scanning' } },
      { status: 500, body: { error: 'x', message: 'Boom' } },
      { body: list },
    ]);
    renderPacks();
    expect(await screen.findByText('scanning packs…')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(3_100);
    expect(screen.queryByText('Boom')).not.toBeInTheDocument();
    expect(screen.getByText('scanning packs…')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(3_100);
    expect(await screen.findByRole('table', { name: 'hall of fame' })).toBeInTheDocument();
  });

  it('shows the error when there is no data at all', async () => {
    sequence('/api/packs', [{ status: 500, body: { error: 'x', message: 'Boom' } }]);
    renderPacks();
    expect(await screen.findByText('Boom')).toBeInTheDocument();
  });

  it('hall of fame ignores inherited keys such as constructor', async () => {
    const odd: PackSummary = { ...beta, id: 'constructor' };
    mockApi({
      ...okRoutes,
      '/api/packs': { body: { ...list, packs: [odd, alpha] } },
      '/api/packs/all': {
        body: { ...all, packs: [odd, alpha], hallOfFame: [hall[1]!] },
      },
    });
    renderPacks();
    const table = await screen.findByRole('table', { name: 'hall of fame' });
    const cells = within(within(table).getAllByRole('row')[1]!).getAllByRole('cell');
    expect(cells.map((c) => c.textContent)).toEqual(['ded_control', '—', '212 h', '221 h']);
  });
});
