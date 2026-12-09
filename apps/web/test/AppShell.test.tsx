import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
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
