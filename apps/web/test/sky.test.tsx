import type { WorldState } from '@sd/shared';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sky } from '../src/components/glass/Sky';
import { worldLabel } from '../src/lib/world';

const world = (over: Partial<WorldState> = {}): WorldState => ({
  available: true,
  daytime: 3000,
  day: 12,
  phase: 'day',
  weather: 'clear',
  ...over,
});

afterEach(() => vi.useRealTimers());

describe('worldLabel', () => {
  it('describes phase, weather and day', () => {
    expect(worldLabel(world())).toBe('☀ день · ясно · день 12');
    expect(worldLabel(world({ phase: 'night', weather: 'rain', day: 1462 }))).toBe(
      '☾ ніч · дощ · день 1462',
    );
    expect(worldLabel(world({ phase: 'sunset', weather: 'thunder' }))).toBe(
      '◐ захід · гроза · день 12',
    );
    expect(worldLabel(world({ phase: 'sunrise' }))).toBe('◑ світанок · ясно · день 12');
  });

  it('omits the day when unknown', () => {
    expect(worldLabel(world({ day: null }))).toBe('☀ день · ясно');
  });

  it('handles an unavailable world and no data', () => {
    expect(worldLabel(world({ available: false }))).toBe('mc вимкнено');
    expect(worldLabel(undefined)).toBe('');
  });
});

describe('Sky', () => {
  it('renders 14 drops in the rain and none when clear', () => {
    const { container, rerender } = render(<Sky world={world({ weather: 'rain' })} />);
    expect(container.querySelectorAll('[data-drop]')).toHaveLength(14);
    rerender(<Sky world={world({ weather: 'clear' })} />);
    expect(container.querySelectorAll('[data-drop]')).toHaveLength(0);
  });

  it('shows the moon at night and the sun by day', () => {
    const { container, rerender } = render(
      <Sky world={world({ phase: 'night', daytime: 18000 })} />,
    );
    expect(container.querySelector('[data-body="moon"]')).not.toBeNull();
    expect(container.querySelector('[data-body="sun"]')).toBeNull();
    rerender(<Sky world={world()} />);
    expect(container.querySelector('[data-body="sun"]')).not.toBeNull();
  });

  it('moves the sun from the left horizon to the zenith', () => {
    const { container, rerender } = render(<Sky world={world({ daytime: 0 })} size={100} />);
    const body = () => container.querySelector<HTMLElement>('[data-body="sun"]')!;
    const dawn = { left: body().style.left, top: body().style.top };
    rerender(<Sky world={world({ daytime: 6000 })} size={100} />);
    expect(parseFloat(body().style.left)).toBeGreaterThan(parseFloat(dawn.left));
    expect(parseFloat(body().style.top)).toBeLessThan(parseFloat(dawn.top));
  });

  it.each([
    [12500, 'moon', (x: number) => x < 0.5],
    [23500, 'moon', (x: number) => x > 0.5],
    [22500, 'moon', (x: number) => x > 0.5],
  ])('daytime %i puts the %s on the correct side', (daytime, kind, ok) => {
    const { container } = render(<Sky world={world({ daytime, phase: 'sunrise' })} size={100} />);
    const el = container.querySelector<HTMLElement>(`[data-body="${kind}"]`)!;
    expect(ok((parseFloat(el.style.left) + 12) / 100)).toBe(true);
  });

  it('puts the sun at the zenith at 6000', () => {
    const { container } = render(<Sky world={world({ daytime: 6000 })} size={100} />);
    const el = container.querySelector<HTMLElement>('[data-body="sun"]')!;
    expect(parseFloat(el.style.left) + 12).toBeCloseTo(50);
  });

  it('says the server is off', () => {
    const { container } = render(<Sky world={world({ available: false })} />);
    expect(screen.getByText('сервер вимкнено')).toBeInTheDocument();
    expect(container.querySelector('[data-body]')).toBeNull();
  });

  it('flashes only in a thunderstorm and stops on unmount', () => {
    vi.useFakeTimers();
    const { container, unmount } = render(<Sky world={world({ weather: 'thunder' })} />);
    expect(container.querySelector('[data-flash]')).toBeNull();
    act(() => vi.advanceTimersByTime(10_000));
    expect(container.querySelector('[data-flash]')).not.toBeNull();
    unmount();
    expect(vi.getTimerCount()).toBe(0);

    const calm = render(<Sky world={world({ weather: 'rain' })} />);
    expect(vi.getTimerCount()).toBe(0);
    calm.unmount();
  });
});
