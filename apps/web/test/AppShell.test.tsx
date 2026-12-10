import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../src/components/AppShell';
import { fakeSocketClient, jsonResponse, renderWithProviders, setViewportWidth } from './utils';

const TABS = ['Огляд', 'Minecraft', 'Контейнери', 'Журнали', 'Історія'];

afterEach(() => vi.unstubAllGlobals());

describe('AppShell', () => {
  it('renders only the dock with five links in a narrow window', () => {
    setViewportWidth(375);
    renderWithProviders(<AppShell>вміст</AppShell>, { route: '/minecraft' });

    const dock = screen.getByRole('navigation', { name: 'Док' });
    expect(
      within(dock)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(TABS);
    expect(screen.queryByRole('navigation', { name: 'Меню' })).not.toBeInTheDocument();
    expect(screen.getByText('вміст')).toBeInTheDocument();
  });

  it('renders the side nav and the dock on desktop', () => {
    setViewportWidth(1280);
    renderWithProviders(<AppShell>вміст</AppShell>);

    expect(screen.getByRole('navigation', { name: 'Меню' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Док' })).getAllByRole('link'),
    ).toHaveLength(5);
    expect(
      within(screen.getByRole('navigation', { name: 'Меню' })).getByRole('link', { name: 'Огляд' }),
    ).toBeInTheDocument();
    expect(screen.getByText('strlts')).toBeInTheDocument();
  });

  it('marks the active tab with aria-current="page"', () => {
    setViewportWidth(375);
    renderWithProviders(<AppShell>вміст</AppShell>, { route: '/containers' });

    const dock = screen.getByRole('navigation', { name: 'Док' });
    expect(within(dock).getByRole('link', { name: /Контейнери/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(dock).getByRole('link', { name: /Огляд/ })).not.toHaveAttribute('aria-current');
  });

  it('shows the workspaces and live stats in the top bar', () => {
    setViewportWidth(1280);
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<AppShell>вміст</AppShell>, { socket: client, route: '/logs' });
    const unsubscribe = client.subscribe('metrics', () => {});
    act(() => sockets[0]!.open());
    act(() =>
      sockets[0]!.receive({
        type: 'metrics',
        data: {
          at: 1,
          cpu: { percent: 12.4, model: 'x', cores: 4 },
          memory: { usedBytes: 4, totalBytes: 8 },
          disk: { usedBytes: 30, totalBytes: 100, availBytes: 70 },
          temperatureC: null,
          network: { rxBytesPerSec: 0, txBytesPerSec: 0 },
          uptimeSec: 1,
          os: 'x',
        },
      }),
    );

    const bar = screen.getByRole('banner');
    expect(within(bar).getByText('cpu 12%')).toBeInTheDocument();
    expect(within(bar).getByText('ram 50%')).toBeInTheDocument();
    expect(within(bar).getByText('disk 30%')).toBeInTheDocument();
    expect(within(bar).getByText('—')).toBeInTheDocument();
    expect(within(bar).getByRole('link', { name: 'Журнали' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    unsubscribe();
    client.close();
  });

  it.each([
    [1280, 'text'],
    [375, 'glyph'],
  ])('shows the world in the top bar at %i px', (width, kind) => {
    setViewportWidth(width);
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<AppShell>вміст</AppShell>, { socket: client });
    expect(screen.queryByText(/день 1462/)).not.toBeInTheDocument();
    act(() => sockets[0]!.open());
    act(() =>
      sockets[0]!.receive({
        type: 'world',
        data: { available: true, daytime: 18000, day: 1462, phase: 'night', weather: 'rain' },
      }),
    );
    const label = '☾ ніч · дощ · день 1462';
    const bar = within(screen.getByRole('banner'));
    if (kind === 'text') expect(bar.getByText(label)).toBeInTheDocument();
    else expect(bar.getByRole('img', { name: label })).toHaveTextContent('☾');
    client.close();
  });

  it('runs the clock in the server time zone from /api/system', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T15:25:00Z'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(200, {
          hostname: 'h',
          user: 'maksym',
          kernel: null,
          dockerVersion: null,
          timezone: 'Asia/Tokyo',
        }),
      ),
    );
    renderWithProviders(<AppShell>вміст</AppShell>);

    const bar = screen.getByRole('banner');
    expect(within(bar).getByText('чт, 10 гру 17:25')).toBeInTheDocument();
    expect(await within(bar).findByText('пт, 11 гру 00:25')).toBeInTheDocument();
  });

  it('keeps the Kyiv clock when /api/system reports an invalid time zone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T15:25:00Z'));
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        hostname: 'h',
        user: 'maksym',
        kernel: null,
        dockerVersion: null,
        timezone: 'Not/AZone',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<AppShell>вміст</AppShell>);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => {});
    const bar = screen.getByRole('banner');
    expect(within(bar).getByText('чт, 10 гру 17:25')).toBeInTheDocument();
  });

  it("shows «відновлюю з'єднання…» instead of stats while the socket reconnects", () => {
    setViewportWidth(1280);
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<AppShell>вміст</AppShell>, { socket: client });
    const unsubscribe = client.subscribe('metrics', () => {});

    act(() => sockets[0]!.open());
    expect(screen.queryByText("відновлюю з'єднання…")).not.toBeInTheDocument();

    act(() => sockets[0]!.drop());
    expect(screen.getByText("відновлюю з'єднання…")).toBeInTheDocument();
    expect(screen.queryByText(/^cpu /)).not.toBeInTheDocument();
    unsubscribe();
    client.close();
  });

  it('«Теми» in the top bar opens the palette on a phone', async () => {
    setViewportWidth(375);
    renderWithProviders(<AppShell>вміст</AppShell>);
    const bar = screen.getByRole('banner');
    expect(within(bar).getByRole('button', { name: 'Вийти' })).toBeInTheDocument();

    await userEvent.click(within(bar).getByRole('button', { name: 'Теми' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Теми')).toBeInTheDocument();
  });

  it('keeps «Теми» and «Вийти» out of the top bar on desktop', () => {
    setViewportWidth(1280);
    renderWithProviders(<AppShell>вміст</AppShell>);

    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Теми' })).toBeNull();
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Вийти' })).toBeNull();
  });

  it('«Теми» opens the theme palette', async () => {
    setViewportWidth(1280);
    renderWithProviders(<AppShell>вміст</AppShell>);

    await userEvent.click(screen.getByRole('button', { name: 'Теми' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('«Вийти» logs out and goes to /login', async () => {
    setViewportWidth(1280);
    const fetchMock = vi.fn<typeof fetch>(async (url) =>
      String(url) === '/api/system' ? jsonResponse(503) : jsonResponse(204),
    );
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
