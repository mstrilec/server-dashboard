import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Bar } from '../src/components/glass/Bar';
import { Sparkline, sparkPoints } from '../src/components/glass/Sparkline';
import { Window } from '../src/components/glass/Window';

describe('glass primitives', () => {
  it('sparkPoints keeps a 1px margin top and bottom', () => {
    expect(sparkPoints([0, 50, 100], 100, 20, 100)).toBe('0.0,19.0 50.0,10.0 100.0,1.0');
  });

  it('sparkPoints without max uses the series max and handles empty input', () => {
    expect(sparkPoints([0, 5, 10], 100, 20)).toBe('0.0,19.0 50.0,10.0 100.0,1.0');
    expect(sparkPoints([], 100, 20)).toBe('');
    expect(sparkPoints([0, 0], 100, 20)).toBe('0.0,19.0 100.0,19.0');
    expect(sparkPoints([7], 100, 20, 7)).toBe('0.0,1.0');
  });

  it('Bar exposes a rounded percentage as a meter', () => {
    render(<Bar value={0.364} label="cpu" />);
    const meter = screen.getByRole('meter', { name: 'cpu' });
    expect(meter).toHaveAttribute('aria-valuenow', '36');
    expect(meter).toHaveAttribute('aria-valuemin', '0');
    expect(meter).toHaveAttribute('aria-valuemax', '100');
  });

  it('Bar clamps out-of-range values', () => {
    render(<Bar value={1.7} label="over" />);
    expect(screen.getByRole('meter', { name: 'over' })).toHaveAttribute('aria-valuenow', '100');
  });

  it('Window staggers its entrance by index', () => {
    render(
      <Window title="cpu" index={3}>
        body
      </Window>,
    );
    const win = screen.getByRole('heading', { name: 'cpu' }).closest('section');
    expect(win).toHaveClass('glass-window');
    expect(win?.style.animationDelay).toBe('180ms');
  });

  it('Window with a title is a region named by it', () => {
    render(<Window title="console">x</Window>);
    expect(screen.getByRole('region', { name: 'console' })).toHaveClass('glass-window');
  });

  it('Window without index sets no delay', () => {
    const { container } = render(<Window>x</Window>);
    expect(container.querySelector('section')?.style.animationDelay).toBe('');
  });

  it('Sparkline renders an empty series without crashing', () => {
    render(<Sparkline values={[]} label="cpu history" />);
    const svg = screen.getByRole('img', { name: 'cpu history' });
    expect(svg.querySelector('polyline')).toHaveAttribute('points', '');
  });
});
