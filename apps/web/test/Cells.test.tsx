import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Cells } from '../src/components/Cells';

describe('Cells', () => {
  it('fills Math.round(value * count) square cells and reports percent', () => {
    const { container } = render(<Cells value={0.31} count={14} label="CPU" />);
    const meter = screen.getByRole('meter', { name: 'CPU' });
    expect(meter).toHaveAttribute('aria-valuenow', '31');
    expect(container.querySelectorAll('[data-cell]')).toHaveLength(14);
    expect(container.querySelectorAll('[data-filled="true"]')).toHaveLength(4);
  });

  it('clamps out-of-range values', () => {
    const { container } = render(<Cells value={1.7} count={20} />);
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '100');
    expect(container.querySelectorAll('[data-filled="true"]')).toHaveLength(20);
  });

  it('shows empty cells and no value when data is missing', () => {
    const { container } = render(<Cells value={null} count={14} />);
    expect(screen.getByRole('meter')).not.toHaveAttribute('aria-valuenow');
    expect(container.querySelectorAll('[data-filled="true"]')).toHaveLength(0);
  });
});
