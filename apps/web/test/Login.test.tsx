import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Login } from '../src/pages/Login';
import { jsonResponse, renderWithProviders } from './utils';

function renderLogin() {
  return renderWithProviders(
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<h1>Home</h1>} />
    </Routes>,
    { route: '/login' },
  );
}

describe('Login', () => {
  it('shows «Wrong password» on 401 and stays on the page', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(401, { error: 'bad_password', message: 'Wrong password' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderLogin();

    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password');
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('heading', { name: 'Home' })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({ password: 'wrong' }),
      }),
    );
  });

  it('shows the API message when rate-limited', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(429, {
          error: 'too_many',
          message: 'Too many attempts. Try again in a minute',
        }),
      ),
    );
    renderLogin();

    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts. Try again in a minute',
    );
  });

  it('goes to / after a successful login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(204)),
    );
    renderLogin();

    await userEvent.type(screen.getByLabelText('Password'), 'right{Enter}');

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
});
