import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RELOAD_KEY, RouteErrorBoundary } from '../src/components/RouteErrorBoundary';

function Boom({ error }: { error: Error }): never {
  throw error;
}

const chunkError = () =>
  new TypeError('Failed to fetch dynamically imported module: /assets/MinecraftPage-x.js');

beforeEach(() => {
  sessionStorage.clear();
  // React reports caught render errors to the console; keep the output clean.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('RouteErrorBoundary', () => {
  it('reloads once when a page chunk is gone after a redeploy', () => {
    const reload = vi.fn();
    render(
      <RouteErrorBoundary reload={reload}>
        <Boom error={chunkError()} />
      </RouteErrorBoundary>,
    );
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RELOAD_KEY)).not.toBeNull();
  });

  it('after one reload, shows the error with a button instead of looping', async () => {
    sessionStorage.setItem(RELOAD_KEY, '1');
    const reload = vi.fn();
    render(
      <RouteErrorBoundary reload={reload}>
        <Boom error={chunkError()} />
      </RouteErrorBoundary>,
    );
    expect(screen.getByText('Не вдалося завантажити сторінку')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Оновити сторінку' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('any other error shows the message without reloading', () => {
    const reload = vi.fn();
    render(
      <RouteErrorBoundary reload={reload}>
        <Boom error={new Error('boom')} />
      </RouteErrorBoundary>,
    );
    expect(screen.getByText('Не вдалося завантажити сторінку')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('renders the page when nothing fails', () => {
    render(
      <RouteErrorBoundary reload={vi.fn()}>
        <p>сторінка</p>
      </RouteErrorBoundary>,
    );
    expect(screen.getByText('сторінка')).toBeInTheDocument();
  });
});
