import type { ContainerSummary, Topology } from '@sd/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import { AppShell } from '../src/components/AppShell';
import { fakeSocketClient, jsonResponse, renderWithProviders, setViewportWidth } from './utils';

const TABS = ['Огляд', 'Minecraft', 'Контейнери', 'Журнали'];

describe('AppShell', () => {
  it('renders bottom tabs in a narrow window', () => {
    setViewportWidth(390);
    renderWithProviders(<AppShell>вміст</AppShell>, { route: '/minecraft' });

    const nav = screen.getByRole('navigation', { name: 'Вкладки' });
    expect(nav).toHaveAttribute('data-placement', 'bottom');
    expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(TABS);
    expect(within(nav).getByRole('link', { name: 'Minecraft' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // On the phone «Вийти» lives at the end of the Overview tab, not in the bar.
    expect(screen.queryByRole('button', { name: 'Вийти' })).not.toBeInTheDocument();
  });

  it('renders header tabs, host name and «Вийти» on desktop', () => {
    setViewportWidth(1280);
    renderWithProviders(<AppShell status="Усе працює">вміст</AppShell>);

    const nav = screen.getByRole('navigation', { name: 'Вкладки' });
    expect(nav).toHaveAttribute('data-placement', 'header');
    expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(TABS);
    expect(screen.getByText('strlts')).toBeInTheDocument();
    expect(screen.getByText('Усе працює')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Вийти' })).toBeInTheDocument();
  });

  it("shows «Відновлюю з'єднання…» while the socket reconnects", () => {
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<AppShell status="Усе працює">вміст</AppShell>, { socket: client });
    const unsubscribe = client.subscribe('metrics', () => {});

    act(() => sockets[0]!.open());
    expect(screen.queryByText("Відновлюю з'єднання…")).not.toBeInTheDocument();

    act(() => sockets[0]!.drop());
    expect(screen.getByText("Відновлюю з'єднання…")).toBeInTheDocument();
    expect(screen.queryByText('Усе працює')).not.toBeInTheDocument();
    unsubscribe();
    client.close();
  });

  it('«Вийти» logs out and goes to /login', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(204));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<AppShell>вміст</AppShell>} />
        <Route path="/login" element={<h1>Вхід</h1>} />
      </Routes>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Вийти' }));

    expect(await screen.findByRole('heading', { name: 'Вхід' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});

describe('header status', () => {
  const topo = (status: 'ok' | 'down'): Topology => ({
    host: { label: 'strlts-server', os: 'Ubuntu', uptimeSec: 1 },
    nodes: [
      {
        id: 'pokedrop',
        label: 'pokedrop',
        side: 'left',
        kind: 'project',
        status,
        running: status === 'ok' ? 1 : 0,
        total: 1,
        description: null,
        containerIds: ['p1'],
      },
    ],
  });
  const containers = (state: ContainerSummary['state']): ContainerSummary[] => [
    {
      id: 'p1',
      name: 'pokedrop-web-1',
      project: 'pokedrop',
      service: 'web',
      state,
      status: '',
      startedAt: null,
      exitCode: null,
      memoryBytes: null,
      protected: false,
      kind: null,
    },
  ];

  it('follows the latest container change even when an older topology fetch is in flight', async () => {
    let releaseStale!: () => void;
    const responses: Array<() => Promise<Response>> = [
      async () => jsonResponse(200, topo('down')), // initial load
      () =>
        new Promise((r) => {
          releaseStale = () => r(jsonResponse(200, topo('down')));
        }), // after the first change: slow, and stale by the time it answers
      async () => jsonResponse(200, topo('ok')), // after the second change
    ];
    const topologyCalls = { n: 0 };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') return jsonResponse(204);
        if (url === '/api/topology') return responses[topologyCalls.n++]!();
        return jsonResponse(404, { error: 'not_found', message: 'Немає' });
      }),
    );
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<AppRoutes />, { socket: client, route: '/containers' });
    expect(await screen.findByText('Усе працює, крім pokedrop')).toBeInTheDocument();
    act(() => sockets[0]!.open());

    act(() => sockets[0]!.receive({ type: 'containers', data: containers('exited') }));
    await waitFor(() => expect(topologyCalls.n).toBe(2));
    act(() => sockets[0]!.receive({ type: 'containers', data: containers('running') }));
    await waitFor(() => expect(topologyCalls.n).toBe(3));
    releaseStale();

    expect(await screen.findByText('Усе працює')).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByText('Усе працює')).toBeInTheDocument();
    expect(topologyCalls.n).toBe(3);
  });
});
