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
      <Route path="/" element={<h1>Домашня</h1>} />
    </Routes>,
    { route: '/login' },
  );
}

describe('Login', () => {
  it('shows «Неправильний пароль» on 401 and stays on the page', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(401, { error: 'bad_password', message: 'Неправильний пароль' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderLogin();

    await userEvent.type(screen.getByLabelText('Пароль'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Увійти' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Неправильний пароль');
    expect(screen.getByLabelText('Пароль')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('heading', { name: 'Домашня' })).not.toBeInTheDocument();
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
        jsonResponse(429, { error: 'too_many', message: 'Забагато спроб. Спробуй за хвилину' }),
      ),
    );
    renderLogin();

    await userEvent.type(screen.getByLabelText('Пароль'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Увійти' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Забагато спроб. Спробуй за хвилину',
    );
  });

  it('goes to / after a successful login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(204)),
    );
    renderLogin();

    await userEvent.type(screen.getByLabelText('Пароль'), 'right{Enter}');

    expect(await screen.findByRole('heading', { name: 'Домашня' })).toBeInTheDocument();
  });
});
